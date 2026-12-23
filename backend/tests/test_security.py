import io
import logging
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import jwt
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy import select

from app.core.config import DEV_JWT_SECRET, Settings
from app.core.hardening import JSON_LIMIT
from app.db.models import RefreshSession
from app.main import create_app
from app.services.sessions import REUSE_GRACE
from tests.conftest import ClassroomFixture, Register

AUTH = "/api/v1/auth"
COOKIE = "verhulst_refresh"
SAFE: dict[str, Any] = {
    "env": "prod",
    "ocr_provider": "local_onnx",
    "jwt_secret": "x" * 40,
    "professor_signup_code": "codigo-da-escola",
    "database_url": "postgresql+asyncpg://app:segredo@db/verhulst",
    "allowed_hosts": ["verhulst.example.com"],
    "email_backend": "none",
}


def person(**changes: Any) -> dict[str, Any]:
    base = {
        "name": "Helena Duarte",
        "registration": "7654321",
        "email": "h@example.com",
        "password": "rio-pedra-sol",
        "role": "PROFESSOR",
    }
    return {**base, **changes}


# --------------------------------------------------------------------------------- sessão


async def test_refresh_cookie_is_out_of_reach_of_scripts(client: AsyncClient) -> None:
    created = await client.post(f"{AUTH}/register", json=person())
    cookie = created.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    assert "path=/api/v1/auth" in cookie
    assert client.cookies[COOKIE] not in created.text


@pytest.mark.usefixtures("app")
async def test_production_cookie_requires_https(database_url: str) -> None:
    settings = Settings(**{**SAFE, "database_url": database_url})
    app = create_app(settings)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://verhulst.example.com") as http:
        payload = person(professor_code="codigo-da-escola")
        created = await http.post(f"{AUTH}/register", json=payload)
        assert "secure" in created.headers["set-cookie"].lower()
        assert "strict-transport-security" in created.headers
        assert (await http.get("/openapi.json")).status_code == 404
        assert (await http.get("/docs")).status_code == 404
        stranger = {"Host": "malicioso.example"}
        assert (await http.get(f"{AUTH}/signup", headers=stranger)).status_code == 400
        # A verificação de saúde responde até pelo endereço do contêiner.
        assert (await http.get("/health", headers=stranger)).status_code == 200
    await app.state.engine.dispose()


async def test_token_rotates_and_a_stolen_copy_ends_the_session(
    app: FastAPI, client: AsyncClient
) -> None:
    access = (await client.post(f"{AUTH}/register", json=person())).json()["access_token"]
    stolen = client.cookies[COOKIE]
    assert (await client.post(f"{AUTH}/refresh")).status_code == 200
    assert client.cookies[COOKIE] != stolen

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as thief:
        thief.cookies.set(COOKIE, stolen)
        # Logo após a troca pode ser só outra aba: renova o acesso, sem entregar token novo.
        nearly = await thief.post(f"{AUTH}/refresh")
        assert nearly.status_code == 200
        assert "set-cookie" not in nearly.headers

        async with app.state.sessions() as db:
            session = (await db.scalars(select(RefreshSession))).one()
            session.rotated_at -= REUSE_GRACE + timedelta(seconds=1)
            await db.commit()
        assert (await thief.post(f"{AUTH}/refresh")).status_code == 401

    # A vítima também sai: ela entra de novo, e o invasor não.
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401
    headers = {"Authorization": f"Bearer {access}"}
    assert (await client.get(f"{AUTH}/me", headers=headers)).status_code == 401


async def test_only_hashes_are_stored(app: FastAPI, client: AsyncClient) -> None:
    await client.post(f"{AUTH}/register", json=person())
    async with app.state.sessions() as db:
        session = (await db.scalars(select(RefreshSession))).one()
    assert client.cookies[COOKIE] not in (session.token_hash, session.previous_hash)


async def test_logout_revokes_the_session_on_the_server(client: AsyncClient) -> None:
    await client.post(f"{AUTH}/register", json=person())
    copy = client.cookies[COOKIE]
    assert (await client.post(f"{AUTH}/logout")).status_code == 204
    assert COOKIE not in client.cookies
    client.cookies.set(COOKIE, copy, path="/api/v1/auth")
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401


async def test_changing_password_ends_other_devices(app: FastAPI, client: AsyncClient) -> None:
    await client.post(f"{AUTH}/register", json=person())
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as other:
        login = {"login": "7654321", "password": "rio-pedra-sol"}
        token = (await other.post(f"{AUTH}/login", json=login)).json()["access_token"]
        change = {"current_password": "rio-pedra-sol", "new_password": "vento-lua-mar"}
        headers = {"Authorization": f"Bearer {token}"}
        assert (await other.post(f"{AUTH}/me/password", json=change, headers=headers)).is_success
        assert (await other.post(f"{AUTH}/refresh")).status_code == 200
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401


@pytest.mark.parametrize("algorithm", ["none", "HS256"])
async def test_forged_tokens_are_rejected(
    client: AsyncClient, register: Register, algorithm: str
) -> None:
    account = await register("ana", "STUDENT")
    claims = {"sub": account.id, "ver": 0, "exp": 4_000_000_000}
    key = "" if algorithm == "none" else "chave-errada-com-mais-de-32-caracteres"
    forged = jwt.encode(claims, key, algorithm=algorithm)
    response = await client.get(f"{AUTH}/me", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401


# ------------------------------------------------------------------------------- cadastro


@pytest.mark.usefixtures("app")
async def test_professor_signup_requires_the_school_code(settings: Settings) -> None:
    from pydantic import SecretStr

    protected = settings.model_copy(update={"professor_signup_code": SecretStr("codigo-da-escola")})
    app = create_app(protected)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        assert (await http.get(f"{AUTH}/signup")).json() == {"professor_code_required": True}
        for code in ("", "errado"):
            denied = await http.post(f"{AUTH}/register", json=person(professor_code=code))
            assert denied.status_code == 403
        student = person(role="STUDENT", registration="2026001", email="")
        assert (await http.post(f"{AUTH}/register", json=student)).status_code == 201
        allowed = person(professor_code="codigo-da-escola")
        assert (await http.post(f"{AUTH}/register", json=allowed)).status_code == 201
    await app.state.engine.dispose()


@pytest.mark.usefixtures("app")
@pytest.mark.parametrize(
    "password", ["12345678", "Senha123", "aaaaaaaa", "x-7654321-x", "helena duarte 1"]
)
async def test_guessable_passwords_are_refused(client: AsyncClient, password: str) -> None:
    response = await client.post(f"{AUTH}/register", json=person(password=password))
    assert response.status_code == 422


@pytest.mark.parametrize(
    "change",
    [
        {"jwt_secret": DEV_JWT_SECRET},
        {"jwt_secret": "curto"},
        {"professor_signup_code": ""},
        {"database_url": "postgresql+asyncpg://verhulst:verhulst_dev@db/verhulst"},
        {"allowed_hosts": ["*"]},
        {"ocr_provider": "mock"},
    ],
)
def test_insecure_production_does_not_start(change: dict[str, Any]) -> None:
    Settings(**SAFE)
    with pytest.raises(ValueError):
        Settings(**{**SAFE, **change})


# -------------------------------------------------------------------- limites e respostas


async def test_spraying_one_password_over_many_accounts_is_limited(client: AsyncClient) -> None:
    codes = [
        (
            await client.post(f"{AUTH}/login", json={"login": f"2026{i:04}", "password": "x"})
        ).status_code
        for i in range(121)
    ]
    assert codes[0] == 401
    assert codes[-1] == 429


async def test_every_spelling_of_a_login_shares_one_count(client: AsyncClient) -> None:
    codes = []
    for i in range(11):
        body = {"login": f"2026{' ' * i}00ab", "password": "x"}
        codes.append((await client.post(f"{AUTH}/login", json=body)).status_code)
    assert codes == [401] * 10 + [429]
    body = {"login": "2026 00AB", "password": "x"}
    assert (await client.post(f"{AUTH}/login", json=body)).status_code == 429


async def test_attempts_on_one_account_are_limited_across_addresses(app: FastAPI) -> None:
    codes = []
    for i in range(32):
        transport = ASGITransport(app=app, client=(f"198.51.100.{i % 4}", 1))
        async with AsyncClient(transport=transport, base_url="http://test") as http:
            body = {"login": f"2026{' ' * i}0001", "password": "x"}
            codes.append((await http.post(f"{AUTH}/login", json=body)).status_code)
    assert codes == [401] * 30 + [429] * 2


async def test_large_bodies_are_cut(client: AsyncClient) -> None:
    async def endless() -> AsyncIterator[bytes]:
        # Sem Content-Length: o limite precisa valer durante a leitura.
        for _ in range(JSON_LIMIT // 1024 + 2):
            yield b"x" * 1024

    headers = {"Content-Type": "application/json"}
    response = await client.post(f"{AUTH}/login", content=endless(), headers=headers)
    assert response.status_code == 413


async def test_responses_carry_protection_headers(client: AsyncClient) -> None:
    response = await client.get(f"{AUTH}/me")
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "default-src 'none'" in response.headers["content-security-policy"]
    assert response.headers["cache-control"] == "no-store"


async def test_validation_errors_do_not_echo_the_password(client: AsyncClient) -> None:
    response = await client.post(f"{AUTH}/register", json=person(password="curta!"))
    assert response.status_code == 422
    assert "curta!" not in response.text


async def test_audit_log_has_no_personal_data(
    client: AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="verhulst.audit"):
        await client.post(f"{AUTH}/register", json=person())
        await client.post(f"{AUTH}/login", json={"login": "7654321", "password": "errada"})
    assert "login.failed" in caplog.text
    for private in ("7654321", "Helena", "h@example.com", "rio-pedra-sol", "errada"):
        assert private not in caplog.text


# ------------------------------------------------------------------------------- arquivos


async def test_photo_location_is_removed(classroom: ClassroomFixture) -> None:
    exif = Image.Exif()
    exif[0x0112] = 6  # foto tirada em pé
    exif.get_ifd(0x8825).update({1: "S", 2: (7.0, 13.0, 0.0)})  # GPS
    exif[0x010F] = "Celular da Ana"
    photo = io.BytesIO()
    Image.new("RGB", (40, 20), "white").save(photo, "JPEG", exif=exif)
    assert Image.open(io.BytesIO(photo.getvalue())).getexif().get_ifd(0x8825)

    sent = await classroom.student.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": "IMAGE", "title": "Caderno"},
        files={"file": ("foto.jpg", photo.getvalue(), "image/jpeg")},
    )
    [attachment] = sent.json()["attachments"]
    file = await classroom.professor.get(f"/attachments/{attachment['id']}/file")
    stored = Image.open(io.BytesIO(file.content))
    assert not stored.getexif()
    assert b"Celular" not in file.content
    assert stored.size == (20, 40)  # a orientação foi aplicada, não perdida
    assert "sandbox" in file.headers["content-security-policy"]
