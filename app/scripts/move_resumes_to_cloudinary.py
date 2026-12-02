"""One-off: moves resumes that are still stored in the database over to Cloudinary, then clears the bytes.

    python -m scripts.move_resumes_to_cloudinary            # shows what WOULD move
    python -m scripts.move_resumes_to_cloudinary --apply    # moves them (safe to re-run)
"""
import os
import sys

sys.path.insert(0, ".")

from sqlalchemy.orm import undefer  # noqa: E402

from core.resume_storage import ResumeStorageError, upload_resume  # noqa: E402
from db.session import SessionLocal  # noqa: E402
from models.submission import CareerApplicationFile  # noqa: E402


def main() -> None:
    apply = "--apply" in sys.argv
    db = SessionLocal()
    moved = failed = 0
    try:
        rows = (
            db.query(CareerApplicationFile)
            .options(undefer(CareerApplicationFile.data))
            .filter(CareerApplicationFile.storage_id.is_(None), CareerApplicationFile.data.isnot(None))
            .all()
        )
        for row in rows:
            print(f"{'MOVING' if apply else 'would move'}: {row.filename} ({row.size} bytes)")
            if not apply:
                continue
            try:
                row.storage_id = upload_resume(row.data, os.path.splitext(row.filename)[1].lower())
                row.data = None
                db.commit()  # one at a time, so a failure part-way loses nothing
                moved += 1
            except ResumeStorageError as e:
                db.rollback()
                failed += 1
                print(f"  FAILED: {e}")
        print(f"Done. moved={moved} failed={failed} found={len(rows)}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
