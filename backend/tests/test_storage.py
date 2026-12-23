from pathlib import Path

import boto3
import pytest
from moto import mock_aws
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import NotFound
from app.services.storage import LocalFilesystemStorage, StorageService, build_storage


async def _round_trip(storage: StorageService) -> None:
    await storage.save("turma/a.pdf", b"conteudo", "application/pdf")
    assert await storage.read("turma/a.pdf") == b"conteudo"
    await storage.delete("turma/a.pdf")
    await storage.delete("turma/a.pdf")
    with pytest.raises(NotFound):
        await storage.read("turma/a.pdf")


async def test_local_storage(tmp_path: Path) -> None:
    storage = LocalFilesystemStorage(tmp_path)
    await _round_trip(storage)
    with pytest.raises(ValueError, match="fora do diretório"):
        await storage.save("../fora.txt", b"x", "text/plain")


async def test_s3_storage(settings: Settings) -> None:
    changes = {
        "storage_backend": "s3",
        "s3_endpoint_url": "",
        "s3_access_key": SecretStr("test"),
        "s3_secret_key": SecretStr("test"),
    }
    with mock_aws():
        boto3.client("s3", region_name="us-east-1").create_bucket(Bucket="verhulst")
        await _round_trip(build_storage(settings.model_copy(update=changes)))
