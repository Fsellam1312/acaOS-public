"""Is acaOS running on what it declares? (foundations of 2026-09-27, W5)

A beta tester found acaOS running on another AI agent's Python and Node,
with packages it imports installed by that agent and listed nowhere. This
module answers, for the health check:

  - which interpreter runs acaOS, and whether it is its own .venv;
  - every third-party import in the code, and whether a requirements file
    declares it: an import nobody declared works only by luck;
  - whether the required packages are installed in that interpreter, and
    which declared optional ones are missing for the skills that use them.

The import scan reads the code (ast), it never imports it.
"""

import ast
import importlib.util
import re
import sys
from pathlib import Path

from . import interpreter, layers, paths

REQUIRED = "requirements.txt"
OPTIONAL = "requirements-optional.txt"

# Distribution name (as pip knows it) -> the module it is imported as, when
# the two differ. Anything else imports under its own name, lowercased, with
# dashes as underscores.
IMPORT_NAME = {
    "pyyaml": "yaml", "python-docx": "docx", "python-dotenv": "dotenv",
    "mem0ai": "mem0", "pinecone-client": "pinecone", "slack-sdk": "slack_sdk",
    "google-auth": "google", "google-auth-oauthlib": "google_auth_oauthlib",
    "google-auth-httplib2": "google_auth_httplib2",
    "google-api-python-client": "googleapiclient", "pymupdf": "pymupdf",
}
NOT_THIRD_PARTY = {"__future__", "acaos", "lib"}


def _stdlib():
    names = set(getattr(sys, "stdlib_module_names", ()))
    return names | set(sys.builtin_module_names)


def _is_stdlib(module):
    """Python 3.9 has no sys.stdlib_module_names: ask where the module lives."""
    import sysconfig
    try:
        spec = importlib.util.find_spec(module)
    except (ImportError, ValueError):
        return False
    if spec is None:
        return False
    if spec.origin in (None, "built-in", "frozen"):
        return True
    stdlib = Path(sysconfig.get_paths()["stdlib"]).resolve()
    origin = Path(spec.origin).resolve()
    return stdlib in origin.parents and "site-packages" not in origin.parts


def requirements(root=None):
    """{import name: (distribution, 'required' | 'optional')}."""
    root = Path(root or paths.ROOT)
    found = {}
    for file, kind in ((OPTIONAL, "optional"), (REQUIRED, "required")):
        path = root / file
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            dist = re.split(r"[<>=!~\[; ]", line, 1)[0].strip().lower()
            found[IMPORT_NAME.get(dist, dist.replace("-", "_"))] = (dist, kind)
    return found


def imports(root=None):
    """{top-level module: ['file:line', ...]} for every import that is
    neither the standard library nor a module of acaOS itself."""
    root = Path(root or paths.ROOT)
    py = [rel for rel in layers.files(root) if rel.endswith(".py")]
    local = {Path(rel).stem for rel in py} | {Path(rel).parent.name for rel in py}
    skip = _stdlib() | NOT_THIRD_PARTY | local
    found = {}
    for rel in py:
        try:
            tree = ast.parse((root / rel).read_text(encoding="utf-8"))
        except (SyntaxError, UnicodeDecodeError, OSError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                names = [node.module]
            else:
                continue
            for name in names:
                top = name.split(".")[0]
                if top in skip or (not hasattr(sys, "stdlib_module_names") and _is_stdlib(top)):
                    continue
                found.setdefault(top, []).append("{}:{}".format(rel, node.lineno))
    return found


def undeclared(root=None):
    """Imports no requirements file declares: {module: ['file:line', ...]}."""
    declared = requirements(root)
    return {m: where for m, where in sorted(imports(root).items()) if m not in declared}


def installed(module):
    try:
        return importlib.util.find_spec(module) is not None
    except (ImportError, ValueError):
        return False


def missing(root=None):
    """Declared packages absent from the running interpreter:
    {'required': [dist...], 'optional': [(dist, [users...])...]}."""
    used = imports(root)
    required, optional = [], []
    for module, (dist, kind) in sorted(requirements(root).items()):
        if installed(module):
            continue
        if kind == "required":
            required.append(dist)
        elif module in used:
            # Only the skills this user has installed: a parked pack needs
            # nothing yet.
            users = sorted({w.split(":")[0] for w in used[module]
                            if not w.startswith(".claude/skills-catalog/")})
            if users:
                optional.append((dist, users))
    return {"required": required, "optional": optional}


def interpreter_state(root=None):
    """The recorded interpreter, the running one, and whether they agree."""
    root = Path(root or paths.ROOT)
    target = interpreter.recorded(root)
    # acaOS's own: the installer's .venv, or the Python embedded in the
    # Windows ZIP (runtime/python), recorded by its launcher (ZIP-2, B(a)).
    own = (root / ".venv", root / "runtime" / "python")
    return {
        "recorded": str(target) if target else None,
        "exists": bool(target and target.exists()),
        "running": sys.executable,
        "same": bool(target and interpreter.running(target)),
        "own_venv": bool(target and any(o in Path(str(target)).parents for o in own)),
    }
