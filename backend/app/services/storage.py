import asyncio
from collections.abc import Iterable
from pathlib import Path
from typing import TYPE_CHECKING, Protocol

from app.core.audit import audit
from app.core.config import Settings
from app.core.errors import NotFound

if TYPE_CHECKING:
    from mypy_boto3_s3 import S3Client


class StorageService(Protocol):
    async def save(self, key: str, data: bytes, content_type: str) -> None: ...

    async def read(self, key: str) -> bytes: ...

    async def delete(self, key: str) -> None: ...


async def delete_files(storage: StorageService, keys: Iterable[str]) -> None:
    """Para depois da transação: o registro já saiu do banco, e uma falha aqui não o traz de volta.

    A falha vai para a auditoria, para quem administra o servidor apagar o que ficou.
    """
    for key in keys:
        try:
            await storage.delete(key)
        except Exception as error:  # cada armazenamento falha de um jeito
            audit("storage.delete_failed", key=key, error=type(error).__name__)


class LocalFilesystemStorage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("Chave de storage fora do diretório permitido")
        return path

    async def save(self, key: str, data: bytes, content_type: str) -> None:
        def write() -> None:
            path = self._path(key)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)

        await asyncio.to_thread(write)

    async def read(self, key: str) -> bytes:
        try:
            return await asyncio.to_thread(self._path(key).read_bytes)
        except FileNotFoundError as error:
            raise NotFound("Arquivo não encontrado.") from error

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self._path(key).unlink, missing_ok=True)


class S3Storage:
    """S3, MinIO ou R2. O cliente do boto3 é síncrono e seguro entre threads."""

    def __init__(self, client: "S3Client", bucket: str) -> None:
        self.client = client
        self.bucket = bucket

    async def save(self, key: str, data: bytes, content_type: str) -> None:
        await asyncio.to_thread(
            self.client.put_object,
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )

    async def read(self, key: str) -> bytes:
        def fetch() -> bytes:
            try:
                return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
            except self.client.exceptions.NoSuchKey as error:
                raise NotFound("Arquivo não encontrado.") from error

        return await asyncio.to_thread(fetch)

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self.client.delete_object, Bucket=self.bucket, Key=key)


def build_storage(settings: Settings) -> StorageService:
    if settings.storage_backend == "local":
        return LocalFilesystemStorage(settings.storage_path)
    try:
        import boto3
        from botocore.config import Config
    except ImportError as error:
        raise RuntimeError("STORAGE_BACKEND=s3 exige `pip install .[s3]`") from error
    access, secret = settings.s3_access_key, settings.s3_secret_key
    client = boto3.client(
        "s3",
        # Vazio no Compose quer dizer AWS.
        endpoint_url=settings.s3_endpoint_url or None,
        region_name=settings.s3_region,
        aws_access_key_id=access.get_secret_value() if access else None,
        aws_secret_access_key=secret.get_secret_value() if secret else None,
        # Serviços compatíveis com S3 nem sempre aceitam os checksums que o boto3 envia por padrão.
        config=Config(
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )
    return S3Storage(client, settings.s3_bucket)
