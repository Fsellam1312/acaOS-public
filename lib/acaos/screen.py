"""The screen of each space: what its Overview shows, in which order.

The cockpit (desktop/) is one generic shell for every user. What varies per
user is data: a screen spec per space, written by hello-baby at onboarding and
rewritten by the goal loops routine when the feedback asks for it, and the
user's own widgets. Neither ever edits the app's code, so a `git pull` stays
safe and a bad widget cannot stop the app from starting.

Layout:
  data/<space>/screen.yaml               the spec (scripts/screen.py write)
  data/<space>/screen-log.json           why each version was written
  data/<space>/widgets/<name>/index.html a widget, one self-contained page
  data/<space>/widgets/<name>/data.json  what it displays (optional)

screen.yaml:
  panels:                   shown first on the space's Overview, in order
    - loop: <objective-id>  a goal loop: its next case to answer, its curve
    - widget: <name>        a widget of this space (height: optional, px)
    - text: <markdown>      a short pinned message (title: optional)
  hide: [stats, actions, activity, library]   standard blocks to leave out

A widget runs in a sandboxed frame: scripts only, no access to the app, the
disk or the other widgets. Its contract:
  - index.html is self-contained (inline style and script, no framework to
    install); dark background, it sits inside the cockpit.
  - once loaded, it receives one message:
      {type: "acaos-widget-data", space, name, language, data}
    where data is its data.json (or null). It posts nothing back that the
    cockpit reads.
  - what it shows changes by rewriting data.json (a script, a routine), not
    its code; its code changes only in a session with the user.
"""

import json
import re
from datetime import date

import yaml

from . import model, paths, store

KINDS = ("loop", "widget", "text")
HIDEABLE = ("stats", "actions", "activity", "library")
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
MAX_PANELS = 12
MAX_TEXT = 2000
MAX_WIDGET_DATA = 200_000
HEIGHT = (80, 900)


class ScreenError(ValueError):
    """A screen spec refused before anything is written."""


def _space(space):
    if space not in model.read_identities():
        raise ScreenError("unknown space {}: expected one of {}".format(
            space, ", ".join(model.read_identities())))
    return paths.DATA / space


def widgets(space):
    """The widgets of a space: [{name, index, data, error}]."""
    base = _space(space) / "widgets"
    found = []
    if not base.exists():
        return found
    for folder in sorted(p for p in base.iterdir() if p.is_dir() and NAME.match(p.name)):
        index = folder / "index.html"
        if not index.is_file() or index.is_symlink():
            continue
        item = {"name": folder.name, "index": str(index), "data": None, "error": None}
        data = folder / "data.json"
        if data.is_file() and not data.is_symlink():
            raw = data.read_text(encoding="utf-8")
            if len(raw) > MAX_WIDGET_DATA:
                item["error"] = "data.json over {} characters".format(MAX_WIDGET_DATA)
            else:
                try:
                    item["data"] = json.loads(raw)
                except ValueError as err:
                    item["error"] = "data.json unreadable: {}".format(err)
        found.append(item)
    return found


def validate(space, doc):
    """The spec, cleaned, or ScreenError naming every problem."""
    if not isinstance(doc, dict):
        raise ScreenError("a screen spec is a mapping with panels and hide")
    from . import loops
    loop_ids = {o["id"] for o in loops.objectives() if o.get("identity") in (space, None, "common")}
    widget_names = {w["name"] for w in widgets(space)}
    problems, panels = [], []
    raw_panels = doc.get("panels") or []
    if not isinstance(raw_panels, list) or len(raw_panels) > MAX_PANELS:
        raise ScreenError("panels is a list of at most {} entries".format(MAX_PANELS))
    for i, panel in enumerate(raw_panels, 1):
        kinds = [k for k in KINDS if isinstance(panel, dict) and k in panel]
        if len(kinds) != 1:
            problems.append("panel {}: exactly one of {}".format(i, ", ".join(KINDS)))
            continue
        kind, value = kinds[0], str(panel[kinds[0]]).strip()
        clean = {kind: value}
        if kind == "loop" and value not in loop_ids:
            problems.append("panel {}: no loop {} in space {}".format(i, value, space))
        if kind == "widget":
            if value not in widget_names:
                problems.append("panel {}: no widget {} in data/{}/widgets/".format(i, value, space))
            if panel.get("height") is not None:
                height = int(panel["height"])
                if not HEIGHT[0] <= height <= HEIGHT[1]:
                    problems.append("panel {}: height between {} and {}".format(i, *HEIGHT))
                clean["height"] = height
        if kind == "text" and not 0 < len(value) <= MAX_TEXT:
            problems.append("panel {}: text of 1 to {} characters".format(i, MAX_TEXT))
        if panel.get("title"):
            clean["title"] = str(panel["title"]).strip()[:80]
        panels.append(clean)
    hide = [str(h) for h in doc.get("hide") or []]
    unknown = sorted(set(hide) - set(HIDEABLE))
    if unknown:
        problems.append("hide: unknown block(s) {}: expected {}".format(
            ", ".join(unknown), ", ".join(HIDEABLE)))
    if problems:
        raise ScreenError("; ".join(problems))
    return {"panels": panels, "hide": sorted(set(hide), key=HIDEABLE.index)}


def read(space):
    """The space's spec as written, {} when there is none."""
    file = _space(space) / "screen.yaml"
    if not file.exists():
        return {}
    return yaml.safe_load(file.read_text(encoding="utf-8")) or {}


def write(space, doc, reason):
    clean = validate(space, doc)
    folder = _space(space)
    header = ("# The screen of space {}: what its Overview shows, in order\n"
              "# (lib/acaos/screen.py). Written for its user, rewritten as the\n"
              "# feedback teaches; history in screen-log.json.\n".format(space))
    store.write_atomic(folder / "screen.yaml", header + yaml.safe_dump(
        clean, sort_keys=False, allow_unicode=True, width=78))
    log = store.load(folder / "screen-log.json", {"changes": []})
    log["changes"].append({"date": date.today().isoformat(), "reason": str(reason)})
    store.save(folder / "screen-log.json", log)
    return clean


def cockpit():
    """Every space's screen as the cockpit shows it. A spec that no longer
    validates (a loop or widget removed since) is shown with its error, and
    the Overview falls back to its standard blocks."""
    screens = {}
    for space in model.read_identities():
        item = {"panels": [], "hide": [], "error": None, "widgets": []}
        try:
            item["widgets"] = widgets(space)
            raw = read(space)
            if raw:
                item.update(validate(space, raw))
        except (ScreenError, ValueError, yaml.YAMLError) as err:
            item["error"] = str(err)
        screens[space] = item
    return {"screens": screens}
