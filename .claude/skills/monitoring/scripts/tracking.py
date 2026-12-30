#!/usr/bin/env python
"""Relational tracking registry.

This is **not** a CRM: no scoring, no segmentation, no sequences. Just what it
takes to know who was approached, when, what should follow and how it ended.
The registries are declared in lib/acaos/paths.py (TRACKING_REGISTRIES).

Fields of an entry:

  id              stable identifier, lowercase, never reassigned
  identity        a space of config/spaces.yaml, always explicit
  contact         the person
  organization    the company, the collective, the venue
  opportunity     what it is about
  status          to_contact | contacted | in_discussion | waiting | confirmed | closed
  certainty       confirmed | probable | to_verify
  events[]        what actually happened, date by date
  last_exchange   derived from the events, never entered
  next_action     derived from the status, never entered
  outcome         the outcome, distinct from the closing
  references[]    useful paths and links

Usage:
  python tracking.py list --registry tracking [--identity <space>] [--status to_contact]
  python tracking.py show --registry tracking <id>
  python tracking.py add --registry tracking --id example-contact --contact "..." \\
      --organization "..." --opportunity "..." --identity <space>
  python tracking.py event --registry tracking <id> --type contacted --detail "message sent"
  python tracking.py set --registry tracking <id> --status in_discussion
  python tracking.py due [--registry tracking] [--today 2026-09-20]
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "lib"))
from acaos import model, paths, store  # noqa: E402

REGISTRIES = paths.TRACKING_REGISTRIES


def registry_file(registry):
    return REGISTRIES[registry]


def load(registry):
    return store.load(registry_file(registry), {"schema": 1, "registry": registry, "entries": []})


def find(doc, identifier):
    for entry in doc.get("entries", []):
        if entry.get("id") == identifier:
            return entry
    return None


def refresh(entry):
    """Recompute what is derived. Nothing derived is ever entered."""
    dates = [f.get("date") for f in entry.get("events", []) if f.get("date")]
    entry["last_exchange"] = max(dates) if dates else None
    entry["next_action"] = model.next_tracking_action(entry)
    return entry


def cmd_list(args):
    doc = load(args.registry)
    entries = doc.get("entries", [])
    if args.identity:
        entries = [e for e in entries if e.get("identity") == args.identity]
    if args.status:
        entries = [e for e in entries if e.get("status") == args.status]
    entries = sorted(entries, key=lambda e: (e.get("next_action", {}).get("deadline") or "9999",
                                             e.get("id", "")))
    print(json.dumps({"status": "success", "registry": args.registry,
                      "count": len(entries), "entries": entries},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_show(args):
    doc = load(args.registry)
    entry = find(doc, args.id)
    if not entry:
        print(json.dumps({"status": "error", "message": "entry not found: " + args.id},
                         ensure_ascii=False))
        return 1
    print(json.dumps({"status": "success", "entry": entry}, ensure_ascii=False, indent=2))
    return 0


def cmd_add(args):
    if not model.valid_id(args.id):
        print(json.dumps({"status": "error",
                          "message": "non-conforming identifier (lowercase, hyphens, 3-64)"},
                         ensure_ascii=False))
        return 1
    identity = model.normalize_identity(args.identity)
    if identity == model.UNASSIGNED:
        print(json.dumps({"status": "error",
                          "message": "identity mandatory and explicit, "
                                     + model.identities_hint()},
                         ensure_ascii=False))
        return 1
    if args.certainty not in model.CERTAINTIES:
        print(json.dumps({"status": "error", "message": "certainty expected among "
                          + ", ".join(model.CERTAINTIES)}, ensure_ascii=False))
        return 1

    with store.lock(registry_file(args.registry)):
        doc = load(args.registry)
        if find(doc, args.id):
            print(json.dumps({"status": "success", "message": "entry already present, nothing changed",
                              "id": args.id, "idempotent": True}, ensure_ascii=False))
            return 0
        entry = {
            "id": args.id,
            "identity": identity,
            "contact": args.contact or "",
            "organization": args.organization or "",
            "opportunity": args.opportunity or "",
            "status": args.status or "to_contact",
            "certainty": args.certainty,
            "events": [],
            "outcome": None,
            "references": list(args.reference or []),
            "notes": args.notes or "",
        }
        model.add_tracking_event(entry, "created", date=args.date,
                                 detail=args.detail or "entry opened")
        refresh(entry)
        doc.setdefault("entries", []).append(entry)
        store.save(registry_file(args.registry), doc)
    print(json.dumps({"status": "success", "id": args.id, "entry": entry},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_event(args):
    if args.type not in model.TRACKING_EVENTS:
        print(json.dumps({"status": "error", "message": "event expected among "
                          + ", ".join(model.TRACKING_EVENTS)}, ensure_ascii=False))
        return 1
    if not model.valid_date(args.date):
        print(json.dumps({"status": "error", "message": "invalid date"}, ensure_ascii=False))
        return 1
    with store.lock(registry_file(args.registry)):
        doc = load(args.registry)
        entry = find(doc, args.id)
        if not entry:
            print(json.dumps({"status": "error", "message": "entry not found: " + args.id},
                             ensure_ascii=False))
            return 1
        _, added = model.add_tracking_event(entry, args.type, date=args.date,
                                            detail=args.detail or "")
        status = model.STATUS_FROM_TRACKING_EVENT.get(args.type)
        if status and entry.get("status") != "closed":
            entry["status"] = status
        if args.outcome:
            if args.outcome not in model.ISSUES:
                print(json.dumps({"status": "error", "message": "outcome expected among "
                                  + ", ".join(model.ISSUES)}, ensure_ascii=False))
                return 1
            entry["outcome"] = args.outcome
        elif args.type == "closed" and not entry.get("outcome"):
            entry["outcome"] = "unknown"
        refresh(entry)
        store.save(registry_file(args.registry), doc)
    print(json.dumps({"status": "success", "id": args.id, "event": args.type,
                      "event_added": added, "idempotent": not added,
                      "entry_status": entry["status"], "next_action": entry["next_action"]},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_set(args):
    """Fix the entered fields of an entry. Derived fields cannot be entered."""
    with store.lock(registry_file(args.registry)):
        doc = load(args.registry)
        entry = find(doc, args.id)
        if not entry:
            print(json.dumps({"status": "error", "message": "entry not found: " + args.id},
                             ensure_ascii=False))
            return 1
        changes = {}
        for field in ("contact", "organization", "opportunity", "notes", "deadline",
                      "certainty", "status", "outcome"):
            value = getattr(args, field, None)
            if value is None:
                continue
            if field == "status" and value not in model.TRACKING_STATUSES:
                print(json.dumps({"status": "error", "message": "status expected among "
                                  + ", ".join(model.TRACKING_STATUSES)}, ensure_ascii=False))
                return 1
            if field == "certainty" and value not in model.CERTAINTIES:
                print(json.dumps({"status": "error", "message": "certainty expected among "
                                  + ", ".join(model.CERTAINTIES)}, ensure_ascii=False))
                return 1
            if field == "outcome" and value not in model.ISSUES:
                print(json.dumps({"status": "error", "message": "outcome expected among "
                                  + ", ".join(model.ISSUES)}, ensure_ascii=False))
                return 1
            entry[field] = value
            changes[field] = value
        if args.reference:
            for ref in args.reference:
                if ref not in entry.setdefault("references", []):
                    entry["references"].append(ref)
            changes["references"] = entry["references"]
        refresh(entry)
        store.save(registry_file(args.registry), doc)
    print(json.dumps({"status": "success", "id": args.id, "changed": changes},
                     ensure_ascii=False, indent=2))
    return 0


def cmd_due(args):
    today = args.today or model.today()
    dues = []
    registries = [args.registry] if args.registry else list(REGISTRIES)
    for registry in registries:
        for entry in load(registry).get("entries", []):
            upcoming = entry.get("next_action") or {}
            deadline = upcoming.get("deadline")
            if entry.get("status") == "closed" or not upcoming.get("action"):
                continue
            if deadline is None or deadline <= today:
                dues.append({"registry": registry, "id": entry["id"],
                             "identity": entry.get("identity"),
                             "contact": entry.get("contact"),
                             "organization": entry.get("organization"),
                             "action": upcoming.get("action"), "deadline": deadline,
                             "certainty": entry.get("certainty")})
    dues.sort(key=lambda d: (d.get("deadline") or "0000", d["id"]))
    print(json.dumps({"status": "success", "today": today, "count": len(dues), "due": dues},
                     ensure_ascii=False, indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)

    def common(p, registry_required=True):
        p.add_argument("--registry", required=registry_required, choices=sorted(REGISTRIES))

    p = sub.add_parser("list")
    common(p)
    p.add_argument("--identity", choices=list(model.IDENTITIES))
    p.add_argument("--status", choices=list(model.TRACKING_STATUSES))

    p = sub.add_parser("show")
    common(p)
    p.add_argument("id")

    p = sub.add_parser("add")
    common(p)
    p.add_argument("--id", required=True)
    p.add_argument("--identity")
    p.add_argument("--contact")
    p.add_argument("--organization")
    p.add_argument("--opportunity")
    p.add_argument("--status", choices=list(model.TRACKING_STATUSES))
    p.add_argument("--certainty", default="to_verify", choices=list(model.CERTAINTIES))
    p.add_argument("--reference", action="append")
    p.add_argument("--notes")
    p.add_argument("--date")
    p.add_argument("--detail")

    p = sub.add_parser("event")
    common(p)
    p.add_argument("id")
    p.add_argument("--type", required=True)
    p.add_argument("--date")
    p.add_argument("--detail")
    p.add_argument("--outcome")

    p = sub.add_parser("set")
    common(p)
    p.add_argument("id")
    p.add_argument("--contact")
    p.add_argument("--organization")
    p.add_argument("--opportunity")
    p.add_argument("--notes")
    p.add_argument("--deadline")
    p.add_argument("--certainty")
    p.add_argument("--status")
    p.add_argument("--outcome")
    p.add_argument("--reference", action="append")

    p = sub.add_parser("due")
    p.add_argument("--registry", choices=sorted(REGISTRIES))
    p.add_argument("--today")

    args = parser.parse_args()
    return {"list": cmd_list, "show": cmd_show, "add": cmd_add, "event": cmd_event,
            "set": cmd_set, "due": cmd_due}[args.cmd](args)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
