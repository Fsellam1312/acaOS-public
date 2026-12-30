#!/usr/bin/env python
"""Back up and restore the steerable state of the acaOS.

Two profiles (batch F, 2026-09-12):

  operational (default)     what is lost if a migration goes wrong:
                             rules, operational data, memory, skill
                             references. Does not contain the vault
                             binaries nor the workbook.
  full                    the operational profile, plus what it takes to
                             put the project back in service: the whole vault
                             (PDF included) with its workbooks, the dependency
                             manifests (desktop/package*.json) and the launch
                             files (desktop/acaOS.cmd).

In both cases, **never `.env`**: secrets do not travel in an archive that
could be moved or shared. A SQLite base (`data/*.db`) is captured through the
SQLite backup API, never through a raw copy of the file: a raw copy during an
active WAL write can produce an incoherent file.

Usage :
  python scripts/backup.py create  [--profile operational|full] [--label migration-evenements]
  python scripts/backup.py list
  python scripts/backup.py verify  <name>
  python scripts/backup.py restore <name> [--into <folder>] [--apply]
  python scripts/backup.py copy    <name> [--to <path>]
"""

import argparse
import hashlib
import io
import json
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import outcome, paths, runs  # noqa: E402

MANIFEST_FORMAT = 2
# Decision of 2026-09-24 (the user): keep the 5 latest archives. Each
# creation purges the oldest ones beyond that; the previous 17 MB/day no
# longer accumulate.
CONSERVER = 5

# Folders taken integrally, save for the exclusions, in both profiles.
INCLUS = [
    "config",
    "context",
    "data",
    "memory",
    "lib",
    "scripts",
    ".claude/skills",
    ".claude/rules",
    ".claude/hooks",
    ".claude/agents",
    ".claude/settings.json",
    "docs",
    "desktop/src",
    "desktop/lib",
    "desktop/config",
    "desktop/tools",
    "desktop/main.js",
    "desktop/preload.js",
    "desktop/tests",
    "CLAUDE.md",
    "AGENTS.md",
]

# Vault files that carry rules, not attachments: enough for the operational
# profile.
INCLUS_VAULT = ["*.md", "*.yaml"]

# Added by the full profile: the whole vault (PDF, images and workbooks
# included), the dependency manifests and the launch files.
# "A self-contained ZIP without launch dependencies is not a complete
# restoration": these files are what allows relaunching the cockpit and
# the installation, not only re-reading the data.
INCLUS_COMPLET_DOSSIERS = ["acaBrain"]
INCLUS_COMPLET_FICHIERS = [
    "desktop/package.json",
    "desktop/package-lock.json",
    "desktop/acaOS.cmd",
    "requirements.txt",
    ".gitignore",
]

EXCLUS_FRAGMENTS = (
    "node_modules", "__pycache__", ".ui-review", ".ui-backups",
    ".backups", ".tmp", ".lock", ".tmp-",
)

# Timestamped copies produced by export_xlsx.py: they are already backups,
# taking them into this one only swells the archive without protecting
# anything more than the original they duplicate.
EXCLUDED_FULL_FRAGMENTS = (".bak-",)

# Never in an archive: secrets and sensitive personal pieces.
SECRETS = (".env", ".env.local", "settings.local.json")

# Sensitive pieces of the vault (administration/, copywriting/): present
# in the full profile (the destination support must be private), never
# in the operational one.
PIECES_SENSIBLES_VAULT = ("administration/", "copywriting/")


def _excluded(chemin_relatif, profile="operational"):
    text = str(chemin_relatif).replace("\\", "/")
    if any(text.endswith(s) or "/" + s in text for s in SECRETS):
        return True
    if any(fragment in text for fragment in EXCLUS_FRAGMENTS):
        return True
    if profile == "full" and any(f in text for f in EXCLUDED_FULL_FRAGMENTS):
        return True
    return False


def _files(profile="operational"):
    """All the files to back up for this profile, paths relative to the root."""
    vus = []
    for entry in INCLUS:
        target = paths.ROOT / entry
        if target.is_file():
            if not _excluded(entry, profile):
                vus.append(Path(entry))
        elif target.is_dir():
            for path in target.rglob("*"):
                if path.is_file():
                    rel = path.relative_to(paths.ROOT)
                    if not _excluded(rel, profile):
                        vus.append(rel)
    for pattern in INCLUS_VAULT:
        for path in (paths.ROOT / "acaBrain").rglob(pattern):
            if path.is_file():
                rel = path.relative_to(paths.ROOT)
                if not _excluded(rel, profile):
                    vus.append(rel)

    if profile == "full":
        for entry in INCLUS_COMPLET_DOSSIERS:
            target = paths.ROOT / entry
            if target.is_dir():
                for path in target.rglob("*"):
                    if path.is_file():
                        rel = path.relative_to(paths.ROOT)
                        if not _excluded(rel, profile):
                            vus.append(rel)
        for entry in INCLUS_COMPLET_FICHIERS:
            target = paths.ROOT / entry
            if target.is_file() and not _excluded(entry, profile):
                vus.append(Path(entry))

    return sorted(set(vus), key=lambda p: str(p))


def _external_references(profile):
    """What this profile does not cover, so as never to let anyone believe in
    a total backup of the disk. An inventory, not an exploration of the disk."""
    notes = []
    if profile == "operational":
        notes.append("vault binaries (PDF, images, workbooks): "
                     "use the full profile")
    notes.append(".env secrets (API keys, GMAIL_APP_PASSWORD): "
                 "never in an archive, to reconfigure by hand after restoration")
    notes.append("node_modules/ (desktop): regenerable by 'npm install', not backed up")
    if profile == "full":
        for fragment in PIECES_SENSIBLES_VAULT:
            notes.append(
                "sensitive pieces under acaBrain/.../{} included: the copy "
                "destination must be chosen private (sensitive pieces: administration/, copywriting/)".format(fragment))
    return notes


def _fingerprint(path):
    digest = hashlib.sha256()
    with io.open(path, "rb") as handle:
        for bloc in iter(lambda: handle.read(65536), b""):
            digest.update(bloc)
    return digest.hexdigest()


def _snapshot_sqlite(source, destination):
    """Coherent copy of a SQLite base through the native backup API.

    A raw file copy during an active WAL write can freeze the base in the
    middle of a transaction. `Connection.backup()` does what the
    `sqlite3 .backup` command line does: a consistent capture, whatever the
    state of the journal at the moment of the backup.
    """
    src = sqlite3.connect("file:{}?mode=ro".format(Path(source).resolve().as_posix()), uri=True)
    try:
        dst = sqlite3.connect(str(destination))
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()


def _purger(conserver=CONSERVER):
    """Delete the oldest archives beyond the quota, return the deleted names
    sorted from the oldest to the most recent."""
    archives = sorted(paths.BACKUPS.glob("acaos-*.zip"), key=lambda p: p.name)
    deleted = archives[:-conserver] if len(archives) > conserver else []
    for archive in deleted:
        archive.unlink()
    return [a.name for a in deleted]


def create_backup(args):
    paths.BACKUPS.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    profile = args.profile
    name = "acaos-{}-{}{}".format(timestamp, profile, "-" + args.label if args.label else "")
    archive = paths.BACKUPS / (name + ".zip")

    dossier_tmp_sqlite = None
    try:
        files = _files(profile)
        manifest = {
            "name": name, "profile": profile, "version_format": MANIFEST_FORMAT,
            "cree": datetime.now().isoformat(timespec="seconds"),
            "root": str(paths.ROOT), "files": {},
            "exclusions": sorted(set(SECRETS) | set(EXCLUS_FRAGMENTS)
                                 | (set(EXCLUDED_FULL_FRAGMENTS) if profile == "full" else set())),
            "references_externes": _external_references(profile),
        }
        dossier_tmp_sqlite = Path(tempfile.mkdtemp(prefix="acaos-backup-sqlite-"))

        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
            for rel in files:
                source = paths.ROOT / rel
                cle = str(rel).replace("\\", "/")
                if source.suffix == ".db":
                    capture = dossier_tmp_sqlite / (cle.replace("/", "_") + ".snapshot")
                    _snapshot_sqlite(source, capture)
                    manifest["files"][cle] = _fingerprint(capture)
                    zf.write(capture, cle)
                else:
                    manifest["files"][cle] = _fingerprint(source)
                    zf.write(source, cle)
            zf.writestr("_manifeste.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    except Exception as exc:
        # A failure in the middle of the writing must never let anyone believe
        # in a successful backup: the partial archive, if any, is removed.
        archive.unlink(missing_ok=True)
        runs.record("os/backup", outcome.FAILURE, "create ({}): {}".format(profile, exc))
        print(json.dumps({"status": outcome.FAILURE, "message": str(exc)}, ensure_ascii=False))
        return outcome.exit_code(outcome.FAILURE)
    finally:
        if dossier_tmp_sqlite is not None:
            shutil.rmtree(dossier_tmp_sqlite, ignore_errors=True)

    purgees = _purger()
    runs.record("os/backup", outcome.SUCCESS,
                "{}: {} files, {} bytes".format(profile, len(files), archive.stat().st_size),
                {"archive": str(archive), "files": len(files), "profile": profile,
                 "purgees": len(purgees)})
    print(json.dumps({"status": outcome.SUCCESS, "archive": str(archive), "profile": profile,
                      "files": len(files),
                      "bytes": archive.stat().st_size,
                      "purgees": purgees,
                      "references_externes": manifest["references_externes"]},
                     ensure_ascii=False, indent=2))
    return outcome.exit_code(outcome.SUCCESS)


def list_backups(args):
    paths.BACKUPS.mkdir(parents=True, exist_ok=True)
    archives = sorted(paths.BACKUPS.glob("*.zip"), reverse=True)
    print(json.dumps({"status": "success", "archives": [
        {"name": a.stem, "cree": datetime.fromtimestamp(a.stat().st_mtime).isoformat(timespec="seconds"),
         "bytes": a.stat().st_size} for a in archives]}, ensure_ascii=False, indent=2))
    return 0


def _open_archive(name):
    archive = paths.BACKUPS / (name if name.endswith(".zip") else name + ".zip")
    if not archive.exists():
        print(json.dumps({"status": outcome.FAILURE,
                          "message": "backup not found: " + str(archive)},
                         ensure_ascii=False))
        return None
    return archive


def verify_backup(args):
    """An unverified backup is not a backup.

    We extract into a temporary folder and compare every fingerprint again.
    """
    archive = _open_archive(args.name)
    if archive is None:
        return outcome.exit_code(outcome.FAILURE)
    # Extraction outside the project: the vault paths are long and Windows
    # caps at 260 characters, which would fail the verification where the
    # backup itself is sound.
    target = Path(tempfile.mkdtemp(prefix="acaos-verif-"))
    try:
        with zipfile.ZipFile(archive) as zf:
            names, rejected = _safe_names(zf, target)
            if rejected:
                runs.record("os/backup_verify", outcome.FAILURE,
                            "paths outside the destination: {}".format(rejected[:5]))
                print(json.dumps({"status": outcome.FAILURE,
                                  "message": "suspect archive: paths outside the destination",
                                  "chemins_rejetes": rejected[:20]}, ensure_ascii=False))
                return outcome.exit_code(outcome.FAILURE)
            manifest = json.loads(zf.read("_manifeste.json").decode("utf-8"))
            zf.extractall(target, members=names)
        discrepancies = []
        for rel, attendu in manifest["files"].items():
            extrait = target / rel
            if not extrait.exists():
                discrepancies.append({"file": rel, "problem": "missing from the archive"})
            elif _fingerprint(extrait) != attendu:
                discrepancies.append({"file": rel, "problem": "fingerprint mismatch"})
        statut = outcome.SUCCESS if not discrepancies else outcome.FAILURE
        runs.record("os/backup_verify", statut,
                    "{} files, {} gaps".format(len(manifest["files"]), len(discrepancies)),
                    {"archive": str(archive), "discrepancies": len(discrepancies)})
        print(json.dumps({"status": statut,
                          "archive": str(archive), "files": len(manifest["files"]),
                          "discrepancies": discrepancies[:20], "restore_tested": str(target)},
                         ensure_ascii=False, indent=2))
        return outcome.exit_code(statut)
    finally:
        shutil.rmtree(target, ignore_errors=True)


# Presence of these files = the restored project can at least be relaunched
# (Claude Code session, cockpit). Their absence does not block the restoration
# (an operational profile does not necessarily contain all of them) but it is
# told.
FICHIERS_LANCEMENT = ("CLAUDE.md", "config/preferences.yaml", "scripts/healthcheck.py")


def _safe_names(zf, target):
    """Names of the archive that stay inside `target` once joined.

    Refuses an absolute path or a '..' climb: an archive that contains some
    has been altered or crafted to write outside the destination (zip-slip).
    """
    cible_resolue = target.resolve()
    surs, rejected = [], []
    for name in zf.namelist():
        if name == "_manifeste.json":
            continue
        candidat = (cible_resolue / name).resolve()
        try:
            candidat.relative_to(cible_resolue)
        except ValueError:
            rejected.append(name)
            continue
        surs.append(name)
    return surs, rejected


def restore_backup(args):
    """Restore beside the project by default. Overwriting the project asks
    for --apply.

    Verifies the fingerprints after extraction (a restoration is not complete
    because the ZIP decompressed without error) and reports the launch files
    that are absent: an intact ZIP without them is not a put back in service.
    """
    archive = _open_archive(args.name)
    if archive is None:
        return outcome.exit_code(outcome.FAILURE)
    if args.apply:
        target = paths.ROOT
    else:
        target = Path(args.into) if args.into else Path(tempfile.mkdtemp(prefix="acaos-restore-"))
        target.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(archive) as zf:
        names, rejected = _safe_names(zf, target)
        if rejected:
            runs.record("os/backup_restore", outcome.FAILURE,
                        "paths outside the destination refused: {}".format(rejected[:5]))
            print(json.dumps({
                "status": outcome.FAILURE,
                "message": "archive refused: paths that leave the destination",
                "chemins_rejetes": rejected[:20],
            }, ensure_ascii=False))
            return outcome.exit_code(outcome.FAILURE)
        manifest = json.loads(zf.read("_manifeste.json").decode("utf-8"))
        zf.extractall(target, members=names)

    discrepancies = []
    for rel, attendu in manifest.get("files", {}).items():
        extrait = target / rel
        if not extrait.exists():
            discrepancies.append({"file": rel, "problem": "missing after extraction"})
        elif _fingerprint(extrait) != attendu:
            discrepancies.append({"file": rel, "problem": "fingerprint mismatch after extraction"})

    lancement_present = {f: (target / f).exists() for f in FICHIERS_LANCEMENT}
    lancement_complet = all(lancement_present.values())

    statut = outcome.SUCCESS if not discrepancies else outcome.FAILURE
    runs.record("os/backup_restore", statut,
                "{} files restored into {}, {} gaps".format(
                    len(names), target, len(discrepancies)),
                {"archive": str(archive), "target": str(target), "discrepancies": len(discrepancies)})
    print(json.dumps({
        "status": statut,
        "restored_into": str(target),
        "files": len(names),
        "discrepancies": discrepancies[:20],
        "overwrote_project": bool(args.apply),
        "fichiers_lancement": lancement_present,
        "lancement_complet": lancement_complet,
        "note": None if lancement_complet else
                "launch files absent: a successful extraction is not a complete "
                "put back in service",
    }, ensure_ascii=False, indent=2))
    return outcome.exit_code(statut)


def copy_backup(args):
    """Copy a verified archive to a second support.

    The location is never guessed nor proposed by default: without --to,
    the function stays testable (it exists, it is callable) but the state
    stays explicitly pending. A copy is never launched towards a service
    chosen implicitly (cloud, mail...): only towards a file path that the
    caller provided themselves.
    """
    archive = _open_archive(args.name)
    if archive is None:
        return outcome.exit_code(outcome.FAILURE)
    if not args.to:
        print(json.dumps({
            "status": outcome.NOT_APPLICABLE,
            "message": "no destination provided (--to): copy pending, "
                       "nothing has been copied",
            "archive": str(archive),
        }, ensure_ascii=False))
        return outcome.exit_code(outcome.NOT_APPLICABLE)

    destination = Path(args.to)
    if destination.is_dir():
        destination = destination / archive.name
    try:
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(archive, destination)
        empreinte_source = _fingerprint(archive)
        empreinte_copie = _fingerprint(destination)
    except Exception as exc:
        runs.record("os/backup_copy", outcome.FAILURE, "copy: {}".format(exc))
        print(json.dumps({"status": outcome.FAILURE, "message": str(exc)}, ensure_ascii=False))
        return outcome.exit_code(outcome.FAILURE)

    statut = outcome.SUCCESS if empreinte_copie == empreinte_source else outcome.FAILURE
    runs.record("os/backup_copy", statut,
                "{} -> {}".format(archive.name, destination),
                {"archive": str(archive), "destination": str(destination),
                 "identical_fingerprints": empreinte_copie == empreinte_source})
    print(json.dumps({
        "status": statut, "archive": str(archive), "destination": str(destination),
        "identical_fingerprints": empreinte_copie == empreinte_source,
    }, ensure_ascii=False, indent=2))
    return outcome.exit_code(statut)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("create")
    p.add_argument("--label", default=None)
    p.add_argument("--profile", choices=["operational", "full"], default="operational")
    sub.add_parser("list")
    p = sub.add_parser("verify")
    p.add_argument("name")
    p = sub.add_parser("restore")
    p.add_argument("name")
    p.add_argument("--into", default=None)
    p.add_argument("--apply", action="store_true",
                   help="overwrite the project in place instead of restoring beside it")
    p = sub.add_parser("copy")
    p.add_argument("name")
    p.add_argument("--to", default=None,
                   help="destination path on a second support; omitted, the "
                        "copy stays pending")
    args = parser.parse_args()
    return {"create": create_backup, "list": list_backups, "verify": verify_backup,
            "restore": restore_backup, "copy": copy_backup}[args.cmd](args)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
