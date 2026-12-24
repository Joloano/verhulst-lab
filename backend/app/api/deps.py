from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import Forbidden, Unauthorized
from app.core.security import read_access_token
from app.db.models import Role, User
from app.services.storage import StorageService

_bearer = HTTPBearer(auto_error=False)


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_storage(request: Request) -> StorageService:
    storage: StorageService = request.app.state.storage
    return storage


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    # As regras de acesso recusam mudanças em uma turma arquivada. Excluir continua possível: quem
    # enviou um documento por engano precisa poder tirá-lo.
    changes = request.method in ("POST", "PUT", "PATCH")
    async with request.app.state.sessions(info={"changes": changes}) as session:
        yield session


AppSettings = Annotated[Settings, Depends(get_app_settings)]
Storage = Annotated[StorageService, Depends(get_storage)]
Db = Annotated[AsyncSession, Depends(get_db)]


async def get_session_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Db,
    settings: AppSettings,
) -> User:
    if credentials is None:
        raise Unauthorized("Entre para continuar.")
    user_id, version = read_access_token(credentials.credentials, settings)
    user = await db.get(User, user_id)
    if user is None or user.deleted_at is not None or user.token_version != version:
        raise Unauthorized("Sessão inválida ou expirada. Entre novamente.")
    return user


# Só para as rotas da própria conta, acessíveis com a senha provisória.
SessionUser = Annotated[User, Depends(get_session_user)]


async def get_current_user(user: SessionUser) -> User:
    if user.must_change_password:
        raise Forbidden("Troque a senha provisória para continuar.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_professor(user: CurrentUser) -> User:
    if user.role != Role.PROFESSOR:
        raise Forbidden("Apenas professores podem fazer isso.")
    return user


Professor = Annotated[User, Depends(get_professor)]
