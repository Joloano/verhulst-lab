"""Envio de e-mail, por SMTP ou gravado em disco durante o desenvolvimento."""

import asyncio
import smtplib
import ssl
from datetime import UTC, datetime
from email.message import EmailMessage
from pathlib import Path
from typing import Protocol
from uuid import uuid4

from app.core.config import Settings

SMTP_TIMEOUT = 15


class EmailSender(Protocol):
    async def send(self, to: str, subject: str, body: str) -> None: ...


class FileEmailSender:
    """Grava cada mensagem em um arquivo de texto, sem enviar nada."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory

    async def send(self, to: str, subject: str, body: str) -> None:
        await asyncio.to_thread(self._write, f"Para: {to}\nAssunto: {subject}\n\n{body}")

    def _write(self, content: str) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        name = f"{datetime.now(UTC):%Y%m%d-%H%M%S-%f}-{uuid4().hex[:8]}.txt"
        (self.directory / name).write_text(content, encoding="utf-8")


class SmtpEmailSender:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    async def send(self, to: str, subject: str, body: str) -> None:
        message = EmailMessage()
        message["From"] = self.settings.email_from
        message["To"] = to
        message["Subject"] = subject
        message.set_content(body)
        # O smtplib é bloqueante.
        await asyncio.to_thread(self._deliver, message)

    def _deliver(self, message: EmailMessage) -> None:
        settings = self.settings
        address = (settings.smtp_host, settings.smtp_port)
        # Confere o certificado do servidor, o que o smtplib não faz por conta própria.
        context = ssl.create_default_context()
        connection = (
            smtplib.SMTP_SSL(*address, timeout=SMTP_TIMEOUT, context=context)
            if settings.smtp_security == "tls"
            else smtplib.SMTP(*address, timeout=SMTP_TIMEOUT)
        )
        with connection as smtp:
            if settings.smtp_security == "starttls":
                smtp.starttls(context=context)
            if settings.smtp_username:
                smtp.login(settings.smtp_username, settings.smtp_password.get_secret_value())
            smtp.send_message(message)


def build_email_sender(settings: Settings) -> EmailSender | None:
    """`None` quando o envio está desligado."""
    if settings.email_backend == "smtp":
        return SmtpEmailSender(settings)
    if settings.email_backend == "file":
        return FileEmailSender(settings.email_path)
    return None
