import asyncio
import logging
import re
import smtplib
from collections.abc import Callable
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import func, select

from app.core import audit
from app.core.config import Settings
from app.db.models import PasswordReset
from app.main import create_app
from app.recovery_link import main as recovery_command
from app.recovery_link import recovery_link
from app.services.email import FileEmailSender, SmtpEmailSender
from tests.conftest import ClassroomFixture, Register
from tests.test_accounts import add_student, sign_in
from tests.test_security import AUTH, SAFE

NEW = "vento-lua-mar"
RESET = f"{AUTH}/password-reset"


class Outbox:
    def __init__(self) -> None:
        self.messages: list[tuple[str, str]] = []

    async def send(self, to: str, subject: str, body: str) -> None:
        self.messages.append((to, body))

    def token(self) -> str:
        found = re.search(r"/#redefinir=([\w-]+)", self.messages[-1][1])
        assert found
        return found[1]


@pytest.fixture
def outbox(app: FastAPI) -> Outbox:
    app.state.email = Outbox()
    return app.state.email  # type: ignore[no-any-return]


async def ask(client: AsyncClient, login: str) -> httpx.Response:
    return await client.post(RESET, json={"login": login})


async def confirm(client: AsyncClient, token: str, password: str = NEW) -> httpx.Response:
    return await client.post(f"{RESET}/confirm", json={"token": token, "new_password": password})


@pytest.mark.parametrize("login", ["1000001", "ANA@example.com"])
async def test_link_changes_the_password_and_ends_every_session(
    app: FastAPI, client: AsyncClient, register: Register, outbox: Outbox, login: str
) -> None:
    account = await register("ana", "STUDENT")
    assert (await ask(client, login)).status_code == 202
    assert outbox.messages[0][0] == "ana@example.com"

    assert (await confirm(client, outbox.token())).status_code == 204
    assert (await account.get("/auth/me")).status_code == 401
    assert (await account.post("/auth/refresh")).status_code == 401
    assert (await sign_in(app, "1000001")).status_code == 401
    assert (await sign_in(app, "1000001", NEW)).status_code == 200


async def test_link_works_once_and_voids_the_others(
    client: AsyncClient, register: Register, outbox: Outbox
) -> None:
    await register("ana", "STUDENT")
    await ask(client, "1000001")
    first = outbox.token()
    await ask(client, "1000001")
    assert (await confirm(client, outbox.token())).status_code == 204
    for token in (outbox.token(), first, "inventado"):
        assert (await confirm(client, token, "outra-senha-boa")).status_code == 422


async def test_link_expires(
    app: FastAPI, client: AsyncClient, register: Register, outbox: Outbox
) -> None:
    await register("ana", "STUDENT")
    await ask(client, "1000001")
    async with app.state.sessions() as db:
        reset = (await db.scalars(select(PasswordReset))).one()
        assert outbox.token() != reset.token_hash
        reset.expires_at -= timedelta(minutes=31)
        await db.commit()
    assert (await confirm(client, outbox.token())).status_code == 422


async def test_changing_the_email_voids_a_pending_link(
    client: AsyncClient, register: Register, outbox: Outbox
) -> None:
    account = await register("ana", "STUDENT")
    await ask(client, "1000001")
    change = {
        "name": "ana",
        "registration": "1000001",
        "email": "nova@example.com",
        "current_password": "senha-segura",
    }
    assert (await account.patch("/auth/me", json=change)).status_code == 200
    assert (await confirm(client, outbox.token())).status_code == 422


async def test_refused_password_does_not_spend_the_link(
    client: AsyncClient, register: Register, outbox: Outbox
) -> None:
    await register("ana", "STUDENT")
    await ask(client, "1000001")
    assert (await confirm(client, outbox.token(), "x-1000001-x")).status_code == 422
    assert (await confirm(client, outbox.token())).status_code == 204


async def test_response_does_not_reveal_whether_the_account_exists(
    app: FastAPI, client: AsyncClient, classroom: ClassroomFixture, outbox: Outbox
) -> None:
    student = (await add_student(classroom))["student"]
    answers = [
        await ask(client, login)
        for login in ("1000001", student["registration"], "9999999", "ninguem@example.com")
    ]
    assert {(answer.status_code, answer.text) for answer in answers} == {(202, "null")}
    # Só a primeira conta tem e-mail.
    assert [to for to, _ in outbox.messages] == ["helena@example.com"]
    async with app.state.sessions() as db:
        assert await db.scalar(select(func.count()).select_from(PasswordReset)) == 1


async def test_requests_are_limited_by_account(
    client: AsyncClient, register: Register, outbox: Outbox
) -> None:
    await register("ana", "STUDENT")
    codes = [(await ask(client, f"1000{' ' * i}001")).status_code for i in range(6)]
    assert codes == [202] * 5 + [429]
    # Trocar a forma de identificar a conta não rende mais mensagens.
    assert (await ask(client, "ana@example.com")).status_code == 202
    assert len(outbox.messages) == 5
    unknown = [(await ask(client, "9999999")).status_code for _ in range(6)]
    assert unknown == codes


async def test_requests_are_limited_by_ip(client: AsyncClient, outbox: Outbox) -> None:
    codes = [(await ask(client, f"2026{i:04}")).status_code for i in range(61)]
    assert codes[-2:] == [202, 429]


async def test_delivery_failure_is_logged_without_personal_data(
    app: FastAPI, client: AsyncClient, register: Register, caplog: pytest.LogCaptureFixture
) -> None:
    class Broken:
        async def send(self, to: str, subject: str, body: str) -> None:
            raise smtplib.SMTPRecipientsRefused({to: (550, b"")})

    app.state.email = Broken()
    await register("ana", "STUDENT")
    with caplog.at_level(logging.INFO, logger="verhulst.audit"):
        assert (await ask(client, "1000001")).status_code == 202
    assert "password_reset.send_failed" in caplog.text
    assert "ana@example.com" not in caplog.text


@pytest.mark.usefixtures("app")
async def test_can_be_turned_off(settings: Settings) -> None:
    app = create_app(settings.model_copy(update={"email_backend": "none"}))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        assert (await http.get(RESET)).json() == {"available": False}
        assert (await ask(http, "1000001")).status_code == 503
    await app.state.engine.dispose()


async def test_file_sender_writes_the_message(settings: Settings) -> None:
    await FileEmailSender(settings.storage_path / "emails").send("a@example.com", "Olá", "Corpo")
    (file,) = (settings.storage_path / "emails").iterdir()
    assert file.read_text(encoding="utf-8") == "Para: a@example.com\nAssunto: Olá\n\nCorpo"


@pytest.mark.parametrize("security", ["starttls", "tls"])
async def test_smtp_sender_encrypts_before_signing_in(
    monkeypatch: pytest.MonkeyPatch, settings: Settings, security: str
) -> None:
    steps: list[str] = []

    def fake(kind: str) -> Callable[..., Any]:
        class Server:
            def __init__(self, host: str, port: int, **options: Any) -> None:
                steps.append(f"{kind} {host}:{port}")
                self.checked = "context" in options

            def __enter__(self) -> "Server":
                return self

            def __exit__(self, *_: object) -> None: ...

            def starttls(self, context: Any) -> None:
                assert context.check_hostname
                steps.append("starttls")

            def login(self, username: str, password: str) -> None:
                steps.append(f"login {username}:{password}")

            def send_message(self, message: Any) -> None:
                steps.append(f"send {message['To']}")

        return Server

    monkeypatch.setattr(smtplib, "SMTP", fake("smtp"))
    monkeypatch.setattr(smtplib, "SMTP_SSL", fake("smtps"))
    changes = {
        "smtp_host": "mail",
        "smtp_username": "u",
        "smtp_password": SecretStr("p"),
        "smtp_security": security,
        "email_from": "lab@example.com",
    }
    sender = SmtpEmailSender(settings.model_copy(update=changes))
    await sender.send("a@example.com", "Assunto", "Corpo")
    opening = ["smtp mail:587", "starttls"] if security == "starttls" else ["smtps mail:587"]
    assert steps == [*opening, "login u:p", "send a@example.com"]


async def test_admin_can_issue_a_link_for_an_account_without_email(
    app: FastAPI, client: AsyncClient, classroom: ClassroomFixture
) -> None:
    student = (await add_student(classroom))["student"]
    link = await recovery_link(student["registration"])
    assert link
    assert (await confirm(client, link.split("#redefinir=")[1])).status_code == 204
    assert (await sign_in(app, student["registration"], NEW)).status_code == 200
    assert await recovery_link("9999999") is None


async def test_a_link_issued_by_the_admin_reaches_the_container_log(
    app: FastAPI,
    classroom: ClassroomFixture,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    student = (await add_student(classroom))["student"]
    log = tmp_path / "saida-do-conteiner"
    monkeypatch.setattr(audit, "CONTAINER_LOG", log)
    monkeypatch.setattr(audit.logger, "handlers", [])
    monkeypatch.setattr(audit.logger, "propagate", True)
    monkeypatch.setattr("sys.argv", ["recovery_link", student["registration"]])
    assert await asyncio.to_thread(recovery_command) == 0

    token = capsys.readouterr().out.split("#redefinir=")[1].strip()
    written = log.read_text("utf-8")
    assert "password_reset.issued_by_admin" in written
    assert student["id"] in written
    assert token not in written


@pytest.mark.parametrize(
    "change",
    [
        {"email_backend": "file"},
        {"smtp_host": ""},
        {"email_from": ""},
        {"smtp_security": "none"},
        {"public_url": "http://verhulst.example.com"},
    ],
)
def test_insecure_email_does_not_start_in_production(change: dict[str, Any]) -> None:
    smtp = {
        **SAFE,
        "email_backend": "smtp",
        "smtp_host": "mail",
        "email_from": "lab@example.com",
        "public_url": "https://verhulst.example.com",
    }
    Settings(**smtp)
    with pytest.raises(ValueError):
        Settings(**{**smtp, **change})
