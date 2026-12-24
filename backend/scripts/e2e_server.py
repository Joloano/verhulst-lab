"""API para a suíte Playwright: banco recriado do zero, OCR simulado e storage temporário.

Uso, a partir de `backend/`: python -m scripts.e2e_server
Usa TEST_DATABASE_URL, se definida; senão, um PostgreSQL 16 embutido.
"""

import asyncio
import os
import shutil
import tempfile
from pathlib import Path

import uvicorn
from alembic.config import Config
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command

DATABASE = "verhulst_e2e"
PORT = 8001


async def recreate_database(server_url: str) -> None:
    engine = create_async_engine(server_url, isolation_level="AUTOCOMMIT")
    async with engine.connect() as connection:
        await connection.execute(text(f"DROP DATABASE IF EXISTS {DATABASE} WITH (FORCE)"))
        await connection.execute(text(f"CREATE DATABASE {DATABASE}"))
    await engine.dispose()


def serve(server_url: str) -> None:
    server = make_url(server_url).set(drivername="postgresql+asyncpg")
    asyncio.run(recreate_database(server.render_as_string(hide_password=False)))
    # Fica em um lugar conhecido, para os testes abrirem os links recebidos.
    outbox = Path(tempfile.gettempdir()) / "verhulst-e2e-emails"
    shutil.rmtree(outbox, ignore_errors=True)
    outbox.mkdir()
    with tempfile.TemporaryDirectory(prefix="verhulst-e2e-") as storage:
        # Definidas antes de importar a aplicação, que lê as configurações uma única vez.
        os.environ |= {
            "ENV": "test",
            "OCR_PROVIDER": "mock",
            "STORAGE_BACKEND": "local",
            "STORAGE_DIR": storage,
            "EMAIL_BACKEND": "file",
            "EMAIL_DIR": str(outbox),
            # Os avisos saem na hora, para os testes não esperarem.
            "NOTICE_INTERVAL_SECONDS": "1",
            "NOTICE_DELAY_MINUTES": "0",
            "PUBLIC_URL": os.environ.get("PUBLIC_URL", "http://localhost:4174"),
            "DATABASE_URL": server.set(database=DATABASE).render_as_string(hide_password=False),
        }
        command.upgrade(Config(Path(__file__).resolve().parents[1] / "alembic.ini"), "head")
        uvicorn.run("app.main:app", port=PORT, log_level="warning")


def main() -> None:
    if url := os.environ.get("TEST_DATABASE_URL"):
        serve(url)
        return
    import pgserver

    server = pgserver.get_server(Path(tempfile.gettempdir()) / "verhulst-lab-pge2e")
    try:
        serve(server.get_uri())
    finally:
        server.cleanup()


if __name__ == "__main__":
    main()
