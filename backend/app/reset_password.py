"""Gera uma senha provisória para quem não consegue recuperar a conta por e-mail.

Uso, por quem administra o servidor: python -m app.reset_password <SIAPE, matrícula ou e-mail>
"""

import asyncio
import sys

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.audit import audit
from app.core.config import get_settings
from app.services.accounts import assign_temporary_password, find_by_login


async def reset(login: str) -> str | None:
    engine = create_async_engine(get_settings().database_url)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            user = await find_by_login(db, login)
            if user is None:
                return None
            password = await assign_temporary_password(db, user)
            audit("admin.password_reset", user_id=user.id)
            return password
    finally:
        await engine.dispose()


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    password = asyncio.run(reset(sys.argv[1]))
    if password is None:
        print("Conta não encontrada.")
        return 1
    print(f"Senha provisória, válida até o primeiro acesso: {password}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
