"""Recuperação de senha por um link de uso único, enviado ao e-mail da conta."""

import asyncio
import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Invalid
from app.core.security import check_new_password, hash_password
from app.db.models import PasswordReset, User
from app.services.sessions import close_all_sessions

SUBJECT = "Trocar a senha do Verhulst Lab"


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _account_state(user: User) -> str:
    """Muda com a senha ou o e-mail: um link pedido antes da mudança deixa de valer."""
    return _hash(f"{user.password_hash}|{user.email}")


def reset_link(public_url: str, token: str) -> str:
    # O token vai no fragmento, que o navegador não envia ao servidor nem a outros sites.
    return f"{public_url.rstrip('/')}/#redefinir={token}"


def reset_message(public_url: str, token: str, minutes: int) -> str:
    # O nome da conta fica de fora: qualquer pessoa pode escrever o que quiser nele.
    return (
        "Alguém pediu para trocar a senha da sua conta no Verhulst Lab.\n\n"
        "Para escolher uma nova senha, abra este link:\n"
        f"{reset_link(public_url, token)}\n\n"
        f"Ele vale por {minutes} minutos e só pode ser usado uma vez.\n\n"
        "Se não foi você, ignore esta mensagem. Sua senha continua a mesma.\n"
    )


async def create_reset(db: AsyncSession, user: User, lifetime: timedelta) -> str:
    now = datetime.now(UTC)
    await db.execute(delete(PasswordReset).where(PasswordReset.expires_at < now))
    token = secrets.token_urlsafe(32)
    db.add(
        PasswordReset(
            user_id=user.id,
            token_hash=_hash(token),
            account_state=_account_state(user),
            expires_at=now + lifetime,
        )
    )
    await db.commit()
    return token


async def reset_password(db: AsyncSession, token: str, new_password: str) -> User:
    """Troca a senha e encerra todas as sessões. Uma senha recusada não gasta o link."""
    reset = await db.scalar(
        # O bloqueio impede que dois pedidos simultâneos usem o mesmo link.
        select(PasswordReset).where(PasswordReset.token_hash == _hash(token)).with_for_update()
    )
    user = await db.get(User, reset.user_id) if reset else None
    if (
        reset is None
        or user is None
        or user.deleted_at is not None
        or reset.expires_at < datetime.now(UTC)
        or reset.account_state != _account_state(user)
    ):
        raise Invalid("Este link expirou ou já foi usado. Peça outro.")
    check_new_password(new_password, user.name, user.registration, user.email)
    user.password_hash = await asyncio.to_thread(hash_password, new_password)
    user.must_change_password = False
    user.token_version += 1
    await close_all_sessions(db, user.id)
    await db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    await db.commit()
    return user
