"""Gera um link de recuperação para quem não tem e-mail na conta.

Uso, por quem administra o servidor: python -m app.recovery_link <SIAPE, matrícula ou e-mail>
Entregue o link em mãos ou por um canal seguro: quem o abrir escolhe a senha da conta.
"""

import asyncio
import sys
from datetime import timedelta

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.audit import audit, start_command_logging
from app.core.config import get_settings
from app.services.accounts import find_by_login
from app.services.password_reset import create_reset, reset_link


async def recovery_link(login: str) -> str | None:
    settings = get_settings()
    engine = create_async_engine(settings.database_url)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            user = await find_by_login(db, login)
            if user is None:
                return None
            token = await create_reset(db, user, timedelta(minutes=settings.reset_link_minutes))
            audit("password_reset.issued_by_admin", user_id=user.id)
            return reset_link(settings.public_url, token)
    finally:
        await engine.dispose()


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    if not get_settings().public_url:
        print("Defina PUBLIC_URL com o endereço do sistema.")
        return 2
    start_command_logging()
    link = asyncio.run(recovery_link(sys.argv[1]))
    if link is None:
        print("Conta não encontrada.")
        return 1
    print(f"Vale por {get_settings().reset_link_minutes} minutos e uma única vez:\n{link}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
