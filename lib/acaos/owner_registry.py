"""One shared owner contract. Version 1 resolves existing owners, never migrates.

Domain is the intended logical role; physicalDomain explicitly reports legacy
monoroot storage. A new layout is refused until its adapters are implemented.
Writer names check routing policy, not human authorization or permission.
"""
import json
import re
from pathlib import Path


def _unique(pairs):
    doc = {}
    for key, value in pairs:
        if key in doc:
            raise ValueError("duplicate owner contract key")
        doc[key] = value
    return doc


def _safe(file):
    for part in (file, *file.parents):
        if part.is_symlink() or (hasattr(part, "is_junction") and part.is_junction()):
            raise ValueError("linked owner path")
        if part.exists() and part.is_file() and part.stat().st_nlink != 1:
            raise ValueError("hardlinked owner path")
    return file


class OwnerRegistry:
    def __init__(self, root):
        if not Path(root).is_absolute():
            raise ValueError("invalid owner root")
        self.root = _safe(Path(root).absolute())
        file = _safe(Path(__file__).with_name("owner-registry.json"))
        self.contract = json.loads(file.read_text(encoding="utf-8"), object_pairs_hook=_unique)
        if self.contract.get("schema") != 1 or not isinstance(self.contract.get("owners"), dict):
            raise ValueError("invalid owner contract")

    def layout(self):
        marker = _safe(self.root / ".acaos/layout.json")
        if not marker.exists():
            return 1
        if not marker.is_file() or marker.stat().st_size > 8000:
            raise ValueError("invalid layout owner")
        doc = json.loads(marker.read_text(encoding="utf-8-sig"), object_pairs_hook=_unique)
        if not isinstance(doc, dict) or type(doc.get("schema")) is not int or doc["schema"] != 1 or type(doc.get("layoutVersion")) is not int or doc["layoutVersion"] not in self.contract["layouts"]:
            raise ValueError("unsupported layout; no legacy fallback or migration")
        if doc["layoutVersion"] == 2 and (self.root.name != "acaOS" or not re.fullmatch(r"[a-f0-9]{32}", str(doc.get("profileId", ""))) or set(doc) - {"schema", "layoutVersion", "profileId", "createdAt"}):
            raise ValueError("invalid separated layout identity")
        return doc["layoutVersion"]

    def resolve(self, key, ids=None, writer=None):
        version = self.layout()
        entry = self.contract["owners"].get(key)
        if entry is None:
            raise ValueError("unknown owner key")
        if version not in entry.get("layouts", [1]):
            raise ValueError("owner adapter is not available for this layout; no fallback")
        ids = {} if ids is None else ids
        if not isinstance(ids, dict):
            raise ValueError("invalid owner scope")
        template = (entry.get("layoutPaths") or {}).get(str(version), entry["path"])
        slots = re.findall(r"\{([A-Za-z]+)(\?)?\}", template)
        names = [name for name, _ in slots]
        if any(name not in names for name in ids):
            raise ValueError("unexpected owner scope")
        parts = template
        scope = {}
        for name, optional in slots:
            value = ids.get(name)
            if value is None and optional:
                parts = parts.replace("{" + name + "?}/", "")
                continue
            limit = self.contract["identifiers"][name]
            if not isinstance(value, str) or not 1 <= len(value) <= limit or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", value):
                raise ValueError("invalid owner identifier")
            scope[name] = value
            parts = parts.replace("{" + name + optional + "}", value)
        if "{" in parts or "}" in parts or parts.startswith(("/", "\\")) or ".." in parts.split("/") or ":" in parts or "\\" in parts:
            raise ValueError("invalid owner path template")
        domain_root=self.root if version==1 else _safe(self.root.parent / self.contract["layoutDomains"][str(version)][entry["domain"]])
        target = _safe(domain_root / parts)
        if not target.absolute().is_relative_to(domain_root):
            raise ValueError("foreign owner path")
        if writer is not None and writer not in entry["policy"]["writers"]:
            raise ValueError("writer is not registered for this owner")
        return {"ownerKey": key, "domain": entry["domain"], "physicalDomain": "legacy" if version==1 else entry["domain"],
                "path": str(target), "schema": entry["schema"], "scope": scope,
                "policy": entry["policy"], "layoutVersion": version}
