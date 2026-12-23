import asyncio
import io
import re
from dataclasses import dataclass
from typing import Protocol

from PIL import Image, ImageOps
from pypdf import PdfReader

from app.core.errors import Invalid, PayloadTooLarge

CHUNK_SIZE = 256 * 1024
MAX_PIXELS = 50_000_000
# Limita os decodificadores do Pillow aos formatos aceitos (sem TIFF, PSD, EPS...).
PILLOW_FORMATS = ("PNG", "JPEG", "WEBP")
IMAGE_FORMATS = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}
EXTENSIONS = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
}


class ReadableUpload(Protocol):
    @property
    def filename(self) -> str | None: ...

    async def read(self, size: int = -1, /) -> bytes: ...


@dataclass(frozen=True, slots=True)
class ValidatedFile:
    data: bytes
    filename: str
    mime_type: str
    page_count: int | None

    @property
    def extension(self) -> str:
        return EXTENSIONS[self.mime_type]


def sniff_mime(data: bytes) -> str | None:
    """Tipo real pelos magic bytes; o Content-Type enviado pelo cliente é ignorado."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _count_pages(data: bytes) -> int:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise Invalid("PDF protegido por senha não é aceito.")
        pages = len(reader.pages)
    except Invalid:
        raise
    except Exception as error:  # o pypdf lança tipos variados para arquivos corrompidos
        raise Invalid("Não foi possível ler o PDF.") from error
    if pages == 0:
        raise Invalid("O PDF não tem páginas.")
    return pages


def _check_image(data: bytes) -> None:
    try:
        with Image.open(io.BytesIO(data), formats=PILLOW_FORMATS) as image:
            width, height = image.size
            if width * height > MAX_PIXELS:
                raise Invalid("A imagem tem resolução alta demais.")
            image.verify()
    except Invalid:
        raise
    except Exception as error:
        raise Invalid("Não foi possível ler a imagem.") from error


def _strip_metadata(data: bytes, mime: str) -> bytes:
    """Regrava a imagem sem metadados: fotos de celular trazem o local onde foram tiradas."""
    with Image.open(io.BytesIO(data), formats=PILLOW_FORMATS) as image:
        # Aplica a orientação antes de descartá-la; senão a foto apareceria deitada.
        upright = ImageOps.exif_transpose(image)
        output = io.BytesIO()
        clean = Image.new(upright.mode, upright.size)
        if upright.mode == "P" and (palette := upright.getpalette()) is not None:
            clean.putpalette(palette)
        clean.paste(upright)
        options = {"image/png": {}, "image/jpeg": {"quality": 92}, "image/webp": {"quality": 92}}
        clean.save(output, IMAGE_FORMATS[mime], **options[mime])
        return output.getvalue()


def clean_filename(filename: str | None, extension: str) -> str:
    name = re.split(r"[\\/]", filename or "")[-1]
    name = "".join(char for char in name if char.isprintable()).strip()
    return name[-200:] or f"arquivo.{extension}"


async def validate_upload(upload: ReadableUpload, max_mb: int) -> ValidatedFile:
    limit = max_mb * 1024 * 1024
    data = bytearray()
    while chunk := await upload.read(CHUNK_SIZE):
        data += chunk
        if len(data) > limit:
            raise PayloadTooLarge(f"O arquivo passa do limite de {max_mb} MB.")
    content = bytes(data)
    mime = sniff_mime(content)
    if mime is None:
        raise Invalid("Envie um arquivo PDF, PNG, JPEG ou WebP.")
    pages: int | None = None
    if mime == "application/pdf":
        pages = await asyncio.to_thread(_count_pages, content)
    else:
        await asyncio.to_thread(_check_image, content)
        try:
            content = await asyncio.to_thread(_strip_metadata, content, mime)
        except Exception as error:  # imagem truncada passa no verify() e falha ao decodificar
            raise Invalid("Não foi possível ler a imagem.") from error
    return ValidatedFile(content, clean_filename(upload.filename, EXTENSIONS[mime]), mime, pages)
