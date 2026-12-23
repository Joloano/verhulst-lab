"""IP que chega à API em produção, com o nginx de verdade e a configuração de `deploy/`."""

import asyncio
import json
import shutil
import socket
from collections.abc import AsyncIterator
from pathlib import Path
from uuid import uuid4

import pytest
import uvicorn
from fastapi import FastAPI
from httpx import AsyncClient, TransportError

NGINX = shutil.which("nginx") or shutil.which("nginx", path="/usr/sbin")
SITE = Path(__file__).parents[2] / "deploy/nginx.conf"

pytestmark = pytest.mark.skipif(NGINX is None, reason="Instale o nginx para testar o proxy")


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
        return port


async def is_ready(http: AsyncClient) -> bool:
    try:
        return (await http.get("/api/v1/auth/signup")).status_code == 200
    except TransportError:
        return False


@pytest.fixture
async def site(app: FastAPI, tmp_path: Path) -> AsyncIterator[AsyncClient]:
    """Cliente do nginx, que encaminha à API como no contêiner de produção."""
    config = uvicorn.Config(
        app, port=free_port(), log_level="error", proxy_headers=True, forwarded_allow_ips="*"
    )
    api = uvicorn.Server(config)
    serving = asyncio.create_task(api.serve())
    port = free_port()
    replacements = {
        "listen 8080;": f"listen 127.0.0.1:{port};",
        "http://api:8000": f"http://127.0.0.1:{config.port}",
        "/usr/share/nginx/html": str(tmp_path),
        "/var/log/nginx/access.log": str(tmp_path / "access.log"),
    }
    text = SITE.read_text("utf-8")
    for original, local in replacements.items():
        assert original in text
        text = text.replace(original, local)
    (tmp_path / "site.conf").write_text(text, "utf-8")
    temporary = "\n".join(
        f"{kind}_temp_path {tmp_path}/{kind};"
        for kind in ("client_body", "proxy", "fastcgi", "uwsgi", "scgi")
    )
    main = tmp_path / "nginx.conf"
    main.write_text(
        f"daemon off; pid {tmp_path}/pid; events {{}}\n"
        f"http {{ access_log off; {temporary} include {tmp_path}/site.conf; }}",
        "utf-8",
    )
    log = tmp_path / "error.log"
    nginx = await asyncio.create_subprocess_exec(str(NGINX), "-e", str(log), "-c", str(main))
    async with AsyncClient(base_url=f"http://127.0.0.1:{port}") as http:
        async with asyncio.timeout(20):
            while not await is_ready(http):
                assert nginx.returncode is None, log.read_text("utf-8")
                await asyncio.sleep(0.05)
        yield http
    nginx.terminate()
    await nginx.wait()
    api.should_exit = True
    await serving


async def sign_in(site: AsyncClient, forwarded: str | None) -> int:
    headers = {} if forwarded is None else {"X-Forwarded-For": forwarded}
    body = {"login": "0000000", "password": "x"}
    return (await site.post("/api/v1/auth/login", json=body, headers=headers)).status_code


@pytest.mark.parametrize(
    ("forwarded", "expected"),
    [
        ("203.0.113.9", "203.0.113.9"),
        ("192.168.1.50", "192.168.1.50"),
        ("2001:db8::7", "2001:db8::7"),
        # O proxy acrescenta o endereço que viu ao que já tinha vindo de fora.
        ("8.8.8.8, 203.0.113.9", "203.0.113.9"),
        ("8.8.8.8, 10.0.0.7", "10.0.0.7"),
        (None, "127.0.0.1"),
    ],
)
async def test_api_sees_who_is_behind_the_https_proxy(
    site: AsyncClient, caplog: pytest.LogCaptureFixture, forwarded: str | None, expected: str
) -> None:
    with caplog.at_level("INFO", logger="verhulst.audit"):
        assert await sign_in(site, forwarded) == 401
    assert json.loads(caplog.records[-1].message)["ip"] == expected


async def test_one_address_at_the_limit_does_not_stop_the_others(site: AsyncClient) -> None:
    codes = [await sign_in(site, "203.0.113.9") for _ in range(11)]
    assert codes == [401] * 10 + [429]
    assert await sign_in(site, "203.0.113.10") == 401


async def test_monitors_reach_the_api_and_the_log_omits_searches(
    site: AsyncClient, tmp_path: Path
) -> None:
    # Sem a rota publicada, um monitor receberia a página inicial, com 200, e a API parada.
    ready = await site.get("/health")
    assert (ready.status_code, ready.json()) == (200, {"status": "ok"})

    student = f"/api/v1/classrooms/{uuid4()}/students"
    assert (await site.get(student, params={"search": "Ana Lima"})).status_code == 401
    log = (tmp_path / "access.log").read_text("utf-8")
    assert f'"GET {student}" 401' in log
    assert "Ana" not in log
    assert "/health" not in log
