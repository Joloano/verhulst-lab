"""Sessões de longa duração, revogáveis no servidor.

O navegador recebe um token opaco em cookie HttpOnly; o banco guarda só o hash. Cada uso troca o
token. Se um token já trocado reaparecer, alguém o copiou, e a sessão inteira é encerrada.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import audit
from app.core.errors import Unauthorized
from app.db.models import RefreshSession, User

# Duas abas podem renovar ao mesmo tempo com o mesmo cookie; isso não é roubo.
REUSE_GRACE = timedelta(seconds=30)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def open_session(db: AsyncSession, user: User, lifetime: timedelta) -> str:
    now = datetime.now(UTC)
    await db.execute(
        delete(RefreshSession).where(
            RefreshSession.user_id == user.id, RefreshSession.expires_at < now
        )
    )
    token = secrets.token_urlsafe(32)
    db.add(
        RefreshSession(
            user_id=user.id, token_hash=_hash(token), rotated_at=now, expires_at=now + lifetime
        )
    )
    return token


async def renew_session(db: AsyncSession, token: str) -> tuple[User, str | None]:
    """Devolve a pessoa e o novo token, ou `None` se outra aba acabou de trocá-lo."""
    digest = _hash(token)
    now = datetime.now(UTC)
    session = await db.scalar(
        select(RefreshSession)
        .where(or_(RefreshSession.token_hash == digest, RefreshSession.previous_hash == digest))
        .with_for_update()
    )
    expired = Unauthorized("Sessão inválida ou expirada. Entre novamente.")
    if session is None or session.expires_at < now:
        raise expired
    user = await db.get(User, session.user_id)
    if user is None or user.deleted_at is not None:
        raise expired
    if session.token_hash != digest:
        if now - session.rotated_at <= REUSE_GRACE:
            return user, None
        await db.delete(session)
        # Invalida também os tokens de acesso que possam ter sido emitidos ao invasor.
        user.token_version += 1
        await db.commit()
        audit("session.reuse_detected", user_id=user.id)
        raise expired
    fresh = secrets.token_urlsafe(32)
    session.previous_hash, session.token_hash = digest, _hash(fresh)
    session.rotated_at = now
    await db.commit()
    return user, fresh


async def close_session(db: AsyncSession, token: str) -> None:
    digest = _hash(token)
    await db.execute(
        delete(RefreshSession).where(
            or_(RefreshSession.token_hash == digest, RefreshSession.previous_hash == digest)
        )
    )


async def close_all_sessions(db: AsyncSession, user_id: UUID) -> None:
    await db.execute(delete(RefreshSession).where(RefreshSession.user_id == user_id))
