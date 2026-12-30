"""Shared foundation of the acaOS.

One single place for what, once duplicated, ends up diverging: the canonical
paths, the atomic writing of the structured files, the event model and the
execution journal of the automations.

The skill scripts import it like this:

    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "lib"))
    from acaos import store, model, paths
"""

from . import interpreter

# Before anything else: run on the interpreter the installer recorded, never
# on whatever `python` the PATH found first (lib/acaos/interpreter.py).
interpreter.ensure()

from . import model, paths, runs, store  # noqa: E402,F401

__all__ = ["model", "paths", "runs", "store"]
