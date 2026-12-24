import asyncio
import io
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import BinaryIO, Protocol

from PIL import Image, ImageOps
from pypdf import PdfReader

from app.core.errors import Invalid, PayloadTooLarge

MAX_PIXELS = 50_000_000
# Acima disto, um JPEG é lido na metade da largura e da altura, que ainda sobra para uma folha.
LARGE_JPEG = 25_000_000
# Uma foto aberta ocupa dezenas de megabytes: só duas por vez. As demais esperam sem ser lidas.
_workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="arquivos")
# Limita os decodificadores do Pillow aos formatos aceitos (sem TIFF, PSD, EPS...).
PILLOW_FORMATS = ("PNG", "JPEG", "WEBP")
IMAGE_FORMATS = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}
SAVE_OPTIONS = {"image/png": {}, "image/jpeg": {"quality": 92}, "image/webp": {"quality": 92}}
EXTENSIONS = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
}


class ReadableUpload(Protocol):
    @property
    def filename(self) -> str | None: ...

    @property
    def file(self) -> BinaryIO: ...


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
        width, height = image.size
        if width * height > LARGE_JPEG:
            # Vale para a leitura do JPEG; os outros formatos ignoram.
            image.draft(None, (width // 2, height // 2))
        # Aplica a orientação antes de descartá-la; senão a foto apareceria deitada.
        ImageOps.exif_transpose(image, in_place=True)
        # Daqui o Pillow levaria comentários e perfis para o arquivo novo.
        image.info.clear()
        output = io.BytesIO()
        image.save(output, IMAGE_FORMATS[mime], **SAVE_OPTIONS[mime])
        return output.getvalue()


def clean_filename(filename: str | None, extension: str) -> str:
    name = re.split(r"[\\/]", filename or "")[-1]
    name = "".join(char for char in name if char.isprintable()).strip()
    return name[-200:] or f"arquivo.{extension}"


def _validate(file: BinaryIO, filename: str | None, max_mb: int) -> ValidatedFile:
    limit = max_mb * 1024 * 1024
    content = file.read(limit + 1)
    if len(content) > limit:
        raise PayloadTooLarge(f"O arquivo passa do limite de {max_mb} MB.")
    mime = sniff_mime(content)
    if mime is None:
        raise Invalid("Envie um arquivo PDF, PNG, JPEG ou WebP.")
    pages: int | None = None
    if mime == "application/pdf":
        pages = _count_pages(content)
    else:
        _check_image(content)
        try:
            content = _strip_metadata(content, mime)
        except Exception as error:  # imagem truncada passa no verify() e falha ao decodificar
            raise Invalid("Não foi possível ler a imagem.") from error
    return ValidatedFile(content, clean_filename(filename, EXTENSIONS[mime]), mime, pages)


async def validate_upload(upload: ReadableUpload, max_mb: int) -> ValidatedFile:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_workers, _validate, upload.file, upload.filename, max_mb)
