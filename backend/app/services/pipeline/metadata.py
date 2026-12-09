"""Facts read straight from the file, without AI: SHA-256 fingerprint and photo EXIF data.

- SHA-256: a unique "fingerprint" of the file bytes. Saved at upload; if the file is ever changed,
  the fingerprint changes too -> proves integrity for the chain of custody.
- EXIF: data the camera writes into a photo: when it was taken, which camera, GPS position.
"""
import hashlib
import io
import logging

from PIL import ExifTags, Image

log = logging.getLogger(__name__)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _exif_time(value) -> str | None:
    """'2026:10:10 21:30:05' -> '2026-10-10T21:30:05'."""
    try:
        date, time = str(value).strip().split(" ")
        return f"{date.replace(':', '-')}T{time[:8]}"
    except (ValueError, AttributeError):
        return None


def _gps_degrees(dms, ref) -> float | None:
    try:
        d, m, s = (float(x) for x in dms)
        value = d + m / 60 + s / 3600
        return round(-value if ref in ("S", "W") else value, 6)
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def extract(data: bytes, mime: str) -> dict:
    """Returns e.g. {"taken_at": "2026-10-10T21:30:05", "camera": "Canon EOS", "gps": {"lat":.., "lng":..}}."""
    if not mime.startswith("image/"):
        return {}
    try:
        img = Image.open(io.BytesIO(data))
        meta: dict = {"width": img.width, "height": img.height}
        exif = img.getexif()
        if not exif:
            return meta
        details = exif.get_ifd(ExifTags.IFD.Exif)
        taken = details.get(ExifTags.Base.DateTimeOriginal) or exif.get(ExifTags.Base.DateTime)
        if _exif_time(taken):
            meta["taken_at"] = _exif_time(taken)
        camera = " ".join(str(exif.get(t, "")).strip() for t in (ExifTags.Base.Make, ExifTags.Base.Model)).strip()
        if camera:
            meta["camera"] = camera
        gps = exif.get_ifd(ExifTags.IFD.GPSInfo)
        if gps:
            lat = _gps_degrees(gps.get(ExifTags.GPS.GPSLatitude), gps.get(ExifTags.GPS.GPSLatitudeRef))
            lng = _gps_degrees(gps.get(ExifTags.GPS.GPSLongitude), gps.get(ExifTags.GPS.GPSLongitudeRef))
            if lat is not None and lng is not None:
                meta["gps"] = {"lat": lat, "lng": lng}
        return meta
    except Exception as e:  # a broken/unusual image must never block the upload
        log.info("Could not read image metadata: %s", e)
        return {}
