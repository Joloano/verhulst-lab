from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from app.core.errors import NotFound
from app.services.storage import LocalFilesystemStorage, S3Storage, StorageService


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


async def test_s3_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket="verhulst")
        await _round_trip(S3Storage(client, "verhulst"))
