"""Resumes live in Cloudinary as PRIVATE files (type "authenticated"): there is no public link to them.
Only the API can read one, by signing a short-lived request, and it only does that for signed-in staff."""
import logging
import uuid

import certifi
import cloudinary
import cloudinary.uploader
import cloudinary.utils
import urllib3

from core import config

log = logging.getLogger(__name__)

cloudinary.config(
    cloud_name=config.CLOUDINARY_CLOUD_NAME,
    api_key=config.CLOUDINARY_API_KEY,
    api_secret=config.CLOUDINARY_API_SECRET,
    secure=True,
)

_http = urllib3.PoolManager(
    cert_reqs="CERT_REQUIRED",
    ca_certs=certifi.where(),
    timeout=urllib3.Timeout(connect=5, read=30),
    retries=2,
)


class ResumeStorageError(Exception):
    pass


def upload_resume(data: bytes, ext: str) -> str:
    """Stores the file and returns its Cloudinary id. Raises ResumeStorageError on any failure."""
    try:
        result = cloudinary.uploader.upload(
            data,
            resource_type="raw",
            type="authenticated",
            folder=f"{config.CLOUDINARY_UPLOAD_FOLDER}/resumes",
            public_id=f"{uuid.uuid4().hex}{ext}",  # raw files keep their extension inside the id
            overwrite=False,
        )
        return result["public_id"]
    except Exception as e:  # network, quota, bad credentials...
        raise ResumeStorageError(str(e)) from e


def fetch_resume(storage_id: str) -> bytes:
    url, _ = cloudinary.utils.cloudinary_url(
        storage_id, resource_type="raw", type="authenticated", sign_url=True, secure=True
    )
    try:
        resp = _http.request("GET", url)
    except Exception as e:
        raise ResumeStorageError(str(e)) from e
    if resp.status != 200:
        raise ResumeStorageError(f"Cloudinary answered {resp.status}")
    return resp.data


def delete_resume(storage_id: str) -> None:
    """Best effort. A leftover file is harmless (private), so a failure here must never block the delete."""
    try:
        cloudinary.uploader.destroy(storage_id, resource_type="raw", type="authenticated")
    except Exception:
        log.warning("Could not remove resume %s from Cloudinary", storage_id, exc_info=True)
