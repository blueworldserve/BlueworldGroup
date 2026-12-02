"""Restore a CMS database backup (the .zip made by the Database section) into the database in DATABASE_URL.

    cd app
    python -m scripts.restore_backup /path/to/blueworld_backup_YYYYMMDD_HHMMSS.zip [--dry-run] [--yes]

Before running it: point DATABASE_URL at the new, EMPTY Postgres and run `alembic upgrade head` (starting the API once does
the same). If the backup is encrypted, give the password in BACKUP_ZIP_PASSWORD (or --password, or you are asked).

Everything happens in ONE transaction: the files are checksum-verified first, then every table in the backup is
emptied and refilled, row counts are checked against the manifest, and only then is it committed. A failure changes nothing.
Stop the API while you restore.
"""
from __future__ import annotations

import argparse
import getpass
import hashlib
import json
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text  # noqa: E402

from core.db_backup import decode_cell, _alembic_revision  # noqa: E402
from db.base import Base  # noqa: E402
from db.session import engine  # noqa: E402

BATCH = 500


def _open(path: str, password: str | None):
    try:
        import pyzipper

        zf = pyzipper.AESZipFile(path, "r")  # reads plain zips too
    except ImportError:
        zf = zipfile.ZipFile(path, "r")
    if password:
        zf.setpassword(password.encode("utf-8"))
    return zf


def _read_all(zf, name: str) -> bytes:
    try:
        return zf.read(name)
    except RuntimeError as e:  # wrong / missing password
        raise SystemExit(f"Cannot read {name}: {e}. Is the backup password right? (BACKUP_ZIP_PASSWORD or --password)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("backup", help="path to the backup .zip")
    ap.add_argument("--password", default=os.getenv("BACKUP_ZIP_PASSWORD") or None)
    ap.add_argument("--dry-run", action="store_true", help="only check the file, change nothing")
    ap.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    ap.add_argument("--force-revision", action="store_true", help="restore even if the migration revisions differ (risky)")
    args = ap.parse_args()

    zf = _open(args.backup, args.password)
    if args.password is None and any(i.flag_bits & 0x1 for i in zf.infolist()):
        zf.setpassword(getpass.getpass("Backup password: ").encode("utf-8"))

    manifest = json.loads(_read_all(zf, "manifest.json"))
    print(f"Backup made {manifest['created_at']}  ·  migration {manifest.get('alembic_revision')}  ·  {manifest['total_rows']} rows in {len(manifest['tables'])} tables")

    # 1. verify every file against its checksum
    blobs: dict[str, bytes] = {}
    for name, info in manifest["tables"].items():
        data = _read_all(zf, info["file"])
        if hashlib.sha256(data).hexdigest() != info["sha256"]:
            raise SystemExit(f"CHECKSUM MISMATCH in {info['file']}: the backup is damaged. Nothing was changed.")
        blobs[name] = data
    print("All files verified against their checksums.")

    # 2. same schema?
    with engine.connect() as conn:
        target_rev = _alembic_revision(conn)
    if target_rev != manifest.get("alembic_revision") and not args.force_revision:
        raise SystemExit(
            f"Target database is at migration {target_rev!r} but the backup is {manifest.get('alembic_revision')!r}.\n"
            "Run `alembic upgrade head` on the new database first (or use the code version the backup was made with)."
        )

    metadata = {t.name: t for t in Base.metadata.sorted_tables}
    unknown = [n for n in manifest["tables"] if n not in metadata]
    if unknown:
        print(f"WARNING: not in this version of the app, skipped: {', '.join(unknown)}")
    order = [t for t in Base.metadata.sorted_tables if t.name in manifest["tables"]]

    if args.dry_run:
        print("Dry run: the backup is valid and matches this database's schema. Nothing was changed.")
        return

    if not args.yes:
        print(f"\nThis will REPLACE the contents of {len(order)} tables in the database at DATABASE_URL.")
        if input("Type 'restore' to continue: ").strip().lower() != "restore":
            raise SystemExit("Cancelled. Nothing was changed.")

    # 3. one transaction: empty, refill, verify counts
    with engine.begin() as conn:
        names = ", ".join(f'"{t.name}"' for t in order)
        conn.execute(text(f"TRUNCATE TABLE {names} RESTART IDENTITY CASCADE"))
        for table in order:
            cols = {c.name: c for c in table.c}
            batch: list[dict] = []
            inserted = 0

            def flush() -> None:
                nonlocal batch, inserted
                if batch:
                    conn.execute(table.insert(), batch)
                    inserted += len(batch)
                    batch = []

            for line in blobs[table.name].decode("utf-8").splitlines():
                if not line.strip():
                    continue
                raw = json.loads(line)
                batch.append({k: decode_cell(cols[k], v) for k, v in raw.items() if k in cols})
                if len(batch) >= BATCH:
                    flush()
            flush()
            expected = manifest["tables"][table.name]["rows"]
            actual = conn.execute(text(f'SELECT count(*) FROM "{table.name}"')).scalar()
            if actual != expected:
                raise SystemExit(f"{table.name}: restored {actual} rows but the backup has {expected}. Rolled back, nothing changed.")
            print(f"  {table.name:<28} {inserted:>8} rows")
    print("\nRestore complete. Start the API, then check the CMS. Images, videos and resumes come from Cloudinary:")
    print("compare with cloudinary_assets.csv inside the backup if anything looks missing.")


if __name__ == "__main__":
    main()
