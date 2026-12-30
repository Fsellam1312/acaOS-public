"""Assembles the acaOS Windows payload and compiles acaOS-Setup.exe.

  python packaging/build.py --runtime DIR --iscc ISCC.exe --out DIR

DIR (--runtime) is a pristine runtime/ folder: embedded Python, Node,
Electron and the ACP adapter. It must not contain Anthropic's SDK, which is
downloaded from its official source at first launch.
"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SKIP = {".gitattributes", ".gitignore", "install.ps1", "install.sh", "ruff.toml"}


def replace(path, pairs):
    data = path.read_bytes()
    for old, new in pairs:
        if old.encode() not in data:
            raise SystemExit("text not found in {}: {}".format(path.name, old))
        data = data.replace(old.encode(), new.encode())
    path.write_bytes(data)


def main():
    p = argparse.ArgumentParser()
    for name in ("--runtime", "--iscc", "--out"):
        p.add_argument(name, required=True, type=Path)
    a = p.parse_args()
    out = a.out.resolve()
    root = out / "payload"
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True)
    tracked = subprocess.run(["git", "-C", str(REPO), "ls-files", "-z"], check=True, capture_output=True)
    for rel in filter(None, tracked.stdout.decode("utf-8").split("\0")):
        if rel in SKIP or rel.startswith("packaging/"):
            continue
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO / rel, root / rel)

    runtime = root / "runtime"
    shutil.copytree(a.runtime, runtime)
    if list(runtime.rglob("claude.exe")) or list(runtime.glob("**/@anthropic-ai/claude-agent-sdk*")):
        raise SystemExit("refused: Anthropic's SDK is in the runtime")
    # The cockpit of this repository replaces the one of the runtime.
    app = runtime / "acaos" / "resources" / "app"
    modules = app.parent / "node_modules.keep"
    (app / "node_modules").rename(modules)
    shutil.rmtree(app)
    shutil.copytree(root / "desktop", app, ignore=shutil.ignore_patterns("acaOS.cmd", "package-lock.json", "scripts"))
    modules.rename(app / "node_modules")

    adapter = runtime / "acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js"
    for path in (runtime / "acp/connexion.cjs", adapter):
        text = path.read_bytes().decode("utf-8")
        start = min(i for i in (text.find("'use strict'"), text.find("import {")) if i >= 0)
        path.write_bytes(("// acaOS: starts Claude Code's ACP adapter.\n" + text[start:]).encode("utf-8"))
    replace(runtime / "acp/connexion.cjs", [("Extrais de nouveau le ZIP d'acaOS", "Relance acaOS-Setup.exe")])
    replace(runtime / "LICENCES.txt", [
        ("acaOS (le depot, a la racine du ZIP) : MIT (texte : LICENSE)",
         "acaOS : tous droits reserves (texte : LICENSE, THIRD-PARTY-NOTICES.txt)")])

    shutil.copyfile(REPO / "packaging/lancer-acaos.cmd", root / "Lancer acaOS.cmd")
    (out / "LICENSE.txt").write_bytes(b"\xef\xbb\xbf" + (REPO / "LICENSE").read_bytes())
    version = json.loads((REPO / "desktop/package.json").read_text(encoding="utf-8"))["version"]
    subprocess.run([str(a.iscc.resolve()), "/Qp", "/DVersion=" + version, "/DOut=" + str(out),
                    str(REPO / "packaging/acaOS.iss")], check=True)


if __name__ == "__main__":
    main()
