"""Fotos e PDFs recebidos: metadados, resolução e quantos são tratados por vez."""

import asyncio
import io
import threading
import time
from dataclasses import dataclass

import pytest
from PIL import Image, ImageCms, PngImagePlugin

from app.services import uploads
from app.services.ocr.local_onnx import LocalOnnxOCRProvider
from app.services.uploads import validate_upload

SECRET = "SEGREDO DA ANA"


@dataclass
class Upload:
    file: io.BytesIO
    filename: str | None = "foto.jpg"


def photo(kind: str, size: tuple[int, int] = (40, 20)) -> Upload:
    """Foto deitada, com o mesmo texto em todo lugar em que cabem metadados."""
    exif = Image.Exif()
    exif[0x0112] = 6
    exif[0x010E] = SECRET
    text = PngImagePlugin.PngInfo()
    text.add_text("Author", SECRET)
    options = {
        "JPEG": {"comment": SECRET.encode(), "xmp": SECRET.encode()},
        "PNG": {"pnginfo": text},
        "WEBP": {"xmp": SECRET.encode()},
    }[kind]
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    data = io.BytesIO()
    image = Image.new("RGB", size, "white")
    image.save(data, kind, exif=exif, icc_profile=profile, **options)
    assert data.getvalue().count(SECRET.encode()) >= 2
    data.seek(0)
    return Upload(data)


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
async def test_no_metadata_survives(kind: str) -> None:
    stored = (await validate_upload(photo(kind), 1)).data
    image = Image.open(io.BytesIO(stored))
    assert image.size == (20, 40)
    assert SECRET.encode() not in stored
    assert not image.getexif()
    assert "icc_profile" not in image.info


async def test_a_huge_photo_is_stored_at_half_the_resolution() -> None:
    """Aberta inteira, ela ocuparia centenas de megabytes."""
    stored = (await validate_upload(photo("JPEG", (6000, 4400)), 1)).data
    assert Image.open(io.BytesIO(stored)).size == (2200, 3000)
    common = (await validate_upload(photo("JPEG", (4000, 3000)), 1)).data
    assert Image.open(io.BytesIO(common)).size == (3000, 4000)


class Counter:
    """Quantas chamadas estão em andamento ao mesmo tempo, no máximo."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.running = self.peak = 0

    def work(self) -> None:
        with self.lock:
            self.running += 1
            self.peak = max(self.peak, self.running)
        time.sleep(0.02)
        with self.lock:
            self.running -= 1


async def test_only_two_files_are_handled_at_a_time(monkeypatch: pytest.MonkeyPatch) -> None:
    counter, original = Counter(), uploads._strip_metadata

    def strip(data: bytes, mime: str) -> bytes:
        counter.work()
        return original(data, mime)

    monkeypatch.setattr(uploads, "_strip_metadata", strip)
    results = await asyncio.gather(*(validate_upload(photo("PNG"), 1) for _ in range(10)))
    assert (len(results), counter.peak) == (10, 2)


async def test_the_local_reader_handles_one_equation_at_a_time() -> None:
    counter, reader = Counter(), LocalOnnxOCRProvider()

    def model(_: bytes) -> tuple[str, float]:
        counter.work()
        return "x=1", 0.0

    reader._model = model
    await asyncio.gather(*(reader.extract_latex(b"") for _ in range(6)))
    assert counter.peak == 1
