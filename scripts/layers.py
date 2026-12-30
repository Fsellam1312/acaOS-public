#!/usr/bin/env python
"""The core and the user layer of this install (lib/acaos/layers.py).

  status                        how many files each layer holds, the user's own
                                skills, and files sitting in a core folder
                                that no apply installed
  apply --from DIR [--dry-run]  install the core of an unpacked release: core
                                files replaced or added, core files the
                                release dropped removed, new seed files
                                created; no existing user file is ever written.
                                Every core file replaced or removed is copied
                                to .backups/core-<timestamp>/ first.
  which PATH                    the layer a path belongs to

Every command prints JSON.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import layers, outcome, paths  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status")
    p = sub.add_parser("apply")
    p.add_argument("--from", dest="source", required=True)
    p.add_argument("--dry-run", action="store_true")
    sub.add_parser("which").add_argument("path")
    args = parser.parse_args()

    try:
        if args.cmd == "status":
            return out(dict(layers.status(), status=outcome.SUCCESS))
        if args.cmd == "which":
            return out({"status": outcome.SUCCESS, "path": args.path,
                        "layer": layers.layer(args.path)})
        report = layers.apply(Path(args.source), paths.ROOT, dry_run=args.dry_run)
        changed = any(report[k] for k in ("added", "replaced", "removed", "seeded"))
        return out(dict(report, status=outcome.SUCCESS if changed else outcome.NOT_APPLICABLE))
    except layers.LayerError as exc:
        return out({"status": "error", "message": str(exc)}, 1)


if __name__ == "__main__":
    sys.exit(main())
