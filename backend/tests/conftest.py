import asyncio
import os
import tempfile
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command
from app.core import security
from app.core.config import Settings, get_settings
from app.db.models import Base
from app.main import create_app

BACKEND = Path(__file__).resolve().parents[1]


async def _execute(url: str, *statements: str) -> None:
    engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as connection:
        for statement in statements:
            await connection.execute(text(statement))
    await engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def cheap_password_hash() -> None:
    """O Argon2 é lento de propósito; os testes usam o custo mínimo."""
    security._hasher = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=8, parallelism=1),))
    security._DUMMY_HASH = security._hasher.hash("senha-inexistente")


def alembic_config() -> Config:
    return Config(BACKEND / "alembic.ini")


@pytest.fixture(scope="session")
def server_url() -> Iterator[str]:
    """TEST_DATABASE_URL, se definida; senão, um PostgreSQL 16 embutido."""
    if url := os.environ.get("TEST_DATABASE_URL"):
        yield url
        return
    pgserver = pytest.importorskip(
        "pgserver", reason="Defina TEST_DATABASE_URL ou instale o pgserver", exc_type=ImportError
    )
    # Os dados ficam entre execuções porque criar o cluster leva vários segundos.
    server = pgserver.get_server(Path(tempfile.gettempdir()) / "verhulst-lab-pgtest")
    yield server.get_uri()
    server.cleanup()


@pytest.fixture(scope="session")
def database_url(server_url: str) -> Iterator[str]:
    """Banco exclusivo dos testes, criado do zero pelas migrações do Alembic."""
    server = make_url(server_url).set(drivername="postgresql+asyncpg")
    # Com `pytest -n`, cada processo tem o próprio banco.
    name = f"verhulst_pytest_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}"
    admin = server.render_as_string(hide_password=False)
    recreate = [f"DROP DATABASE IF EXISTS {name} WITH (FORCE)", f"CREATE DATABASE {name}"]
    asyncio.run(_execute(admin, *recreate))
    url = server.set(database=name).render_as_string(hide_password=False)
    os.environ["DATABASE_URL"] = url
    get_settings.cache_clear()
    command.upgrade(alembic_config(), "head")
    yield url


@pytest.fixture
def settings(database_url: str, tmp_path: Path) -> Settings:
    return Settings(
        env="test",
        database_url=database_url,
        storage_dir=tmp_path,
        email_dir=tmp_path / "emails",
        max_upload_mb=1,
    )


@pytest.fixture
async def app(settings: Settings) -> AsyncIterator[FastAPI]:
    application = create_app(settings)
    yield application
    tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
    async with application.state.engine.begin() as connection:
        await connection.execute(text(f"TRUNCATE {tables} CASCADE"))
    await application.state.engine.dispose()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http


@dataclass
class Account:
    """Cliente HTTP já autenticado."""

    http: AsyncClient
    id: str

    async def get(self, path: str, **kwargs: Any) -> Any:
        return await self.http.get(f"/api/v1{path}", **kwargs)

    async def post(self, path: str, **kwargs: Any) -> Any:
        return await self.http.post(f"/api/v1{path}", **kwargs)

    async def patch(self, path: str, **kwargs: Any) -> Any:
        return await self.http.patch(f"/api/v1{path}", **kwargs)

    async def delete(self, path: str, **kwargs: Any) -> Any:
        return await self.http.delete(f"/api/v1{path}", **kwargs)


type Register = Callable[[str, str], Awaitable[Account]]


@pytest.fixture
async def register(app: FastAPI) -> AsyncIterator[Register]:
    clients: list[AsyncClient] = []

    async def create(name: str, role: str) -> Account:
        number = str(1000001 + len(clients))
        http = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        clients.append(http)
        payload = {
            "name": name,
            "registration": number,
            "email": f"{name}@example.com",
            "password": "senha-segura",
            "role": role,
        }
        response = await http.post("/api/v1/auth/register", json=payload)
        assert response.status_code == 201, response.text
        http.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
        me = await http.get("/api/v1/auth/me")
        return Account(http, me.json()["id"])

    yield create
    for http in clients:
        await http.aclose()


@dataclass
class ClassroomFixture:
    id: str
    invite_code: str
    professor: Account
    student: Account
    other_student: Account
    outsider: Account


@pytest.fixture
async def classroom(register: Register) -> ClassroomFixture:
    professor = await register("helena", "PROFESSOR")
    body = (await professor.post("/classrooms", json={"title": "EDO I"})).json()
    accounts = [await register(name, "STUDENT") for name in ("ana", "bruno", "carla")]
    for account in accounts[:2]:
        joined = await account.post("/classrooms/join", json={"invite_code": body["invite_code"]})
        assert joined.status_code == 200
    return ClassroomFixture(body["id"], body["invite_code"], professor, *accounts)
