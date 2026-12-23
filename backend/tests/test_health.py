import asyncio

import pytest
from httpx import ASGITransport, AsyncClient

from app import main
from app.core.config import Settings


async def test_ready_when_the_database_answers(client: AsyncClient) -> None:
    response = await client.get("/health")
    assert (response.status_code, response.json()) == (200, {"status": "ok"})
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("database", ["parado", "travado"])
async def test_not_ready_without_the_database(
    database: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(main, "HEALTH_TIMEOUT", 0.2)
    # Aceita a conexão e nunca responde, como um banco sem memória ou sem disco.
    silent = await asyncio.start_server(lambda *_: None, "127.0.0.1", 0)
    port = silent.sockets[0].getsockname()[1]
    if database == "parado":
        silent.close()
    app = main.create_app(
        Settings(env="test", database_url=f"postgresql+asyncpg://u:p@127.0.0.1:{port}/b")
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        with caplog.at_level("INFO", logger="verhulst.audit"):
            response = await http.get("/health")
    silent.close()
    assert response.status_code == 503
    assert response.json() == {"detail": "O banco de dados não respondeu."}
    assert '"event": "database.unavailable"' in caplog.text
