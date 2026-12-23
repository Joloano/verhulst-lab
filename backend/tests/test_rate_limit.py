import asyncio
from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.core.config import Settings
from app.core.errors import TooManyRequests
from app.core.rate_limit import (
    MemoryRateLimiter,
    PostgresRateLimiter,
    RateLimiter,
    address_key,
)
from app.db.models import RateLimit
from app.main import create_app


@pytest.fixture
async def engine(app: FastAPI) -> AsyncEngine:
    engine: AsyncEngine = app.state.engine
    return engine


@pytest.fixture
async def broken() -> AsyncIterator[AsyncEngine]:
    # Porta sem servidor: a conexão é recusada.
    engine = create_async_engine("postgresql+asyncpg://x:x@127.0.0.1:1/x")
    yield engine
    await engine.dispose()


async def allowed(limiter: RateLimiter, key: str) -> bool:
    try:
        await limiter.check(key)
    except TooManyRequests:
        return False
    return True


def test_addresses_of_one_ipv6_network_count_together() -> None:
    assert address_key("2001:db8:0:1::7") == address_key("2001:db8:0:1:ffff::1")
    assert address_key("2001:db8:0:1::7") != address_key("2001:db8:0:2::7")
    assert address_key("::ffff:203.0.113.9") == address_key("203.0.113.9") == "203.0.113.9"
    assert address_key("203.0.113.9") != address_key("203.0.113.10")
    assert address_key("?") == "?"


async def test_memory_window_slides() -> None:
    limiter = MemoryRateLimiter(2, 0.1)
    assert [await allowed(limiter, "a") for _ in range(3)] == [True, True, False]
    assert await allowed(limiter, "b")
    await asyncio.sleep(0.12)
    assert await allowed(limiter, "a")


async def test_count_is_shared_and_exact_under_concurrency(engine: AsyncEngine) -> None:
    replicas = [PostgresRateLimiter(engine, "login", 5, 60) for _ in range(2)]
    results = await asyncio.gather(*(allowed(replicas[i % 2], "ip") for i in range(12)))
    assert sum(results) == 5
    assert await allowed(replicas[0], "outro ip")
    assert await allowed(PostgresRateLimiter(engine, "ocr", 5, 60), "ip")


async def test_window_restarts_when_it_ends(engine: AsyncEngine) -> None:
    limiter = PostgresRateLimiter(engine, "login", 1, 60)
    assert [await allowed(limiter, "ip") for _ in range(2)] == [True, False]
    async with engine.begin() as connection:
        await connection.execute(text("UPDATE rate_limits SET expires_at = now()"))
    assert [await allowed(limiter, "ip") for _ in range(2)] == [True, False]


async def test_keys_are_stored_as_hashes(engine: AsyncEngine) -> None:
    await PostgresRateLimiter(engine, "login", 1, 60).check("ana@example.com")
    async with engine.connect() as connection:
        key = await connection.scalar(select(RateLimit.key))
    assert key is not None
    assert len(key) == 64


async def test_falls_back_to_memory_when_the_database_is_down(
    broken: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    limiter = PostgresRateLimiter(broken, "login", 2, 60)
    with caplog.at_level("INFO", logger="verhulst.audit"):
        assert [await allowed(limiter, "ana") for _ in range(3)] == [True, True, False]
    assert "rate_limit.unavailable" in caplog.text
    assert "ana" not in caplog.text.replace("rate_limit.unavailable", "")


@pytest.mark.usefixtures("app")
async def test_two_api_processes_share_the_login_limit(
    settings: Settings, engine: AsyncEngine
) -> None:
    shared = settings.model_copy(update={"rate_limit_backend": "postgres"})
    codes = []
    apps = [create_app(shared), create_app(shared)]
    for i in range(12):
        transport = ASGITransport(app=apps[i % 2])
        async with AsyncClient(transport=transport, base_url="http://test") as http:
            body = {"login": "20260001", "password": "errada"}
            codes.append((await http.post("/api/v1/auth/login", json=body)).status_code)
    assert codes == [401] * 10 + [429] * 2
    async with engine.connect() as connection:
        assert await connection.scalar(select(func.count()).select_from(RateLimit)) == 3
    for application in apps:
        await application.state.engine.dispose()
        await application.state.limiter_engine.dispose()
