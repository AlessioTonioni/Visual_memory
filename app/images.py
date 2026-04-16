import io
import secrets
from pathlib import Path

from PIL import Image, ImageOps

from .config import IMAGE_MAX_DIM, IMAGE_QUALITY, IMAGES_DIR


def resize_to_jpeg(raw: bytes) -> bytes:
    """Resize to max dim, return JPEG bytes (no disk IO)."""
    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    img.thumbnail((IMAGE_MAX_DIM, IMAGE_MAX_DIM), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=IMAGE_QUALITY, optimize=True)
    return buf.getvalue()


def resize_and_save(raw: bytes) -> tuple[str, bytes]:
    """Resize image, persist to disk, return (filename, jpeg_bytes)."""
    jpeg_bytes = resize_to_jpeg(raw)
    name = f"{secrets.token_urlsafe(12)}.jpg"
    (IMAGES_DIR / name).write_bytes(jpeg_bytes)
    return name, jpeg_bytes


def image_path(name: str) -> Path:
    return IMAGES_DIR / name


def delete_image(name: str) -> None:
    p = image_path(name)
    if p.exists():
        p.unlink()
