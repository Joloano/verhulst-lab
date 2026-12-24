import asyncio
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, FastAPI, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AppSettings, Db, SessionUser, Storage
from app.api.schemas import (
    AccountPatch,
    LoginIn,
    NoticesIn,
    PasswordIn,
    PasswordProof,
    PasswordResetIn,
    PasswordResetOut,
    PasswordResetRequest,
    RegisterIn,
    SignupOut,
    TokensOut,
    UserOut,
)
from app.core.audit import audit
from app.core.config import Settings
from app.core.errors import (
    Forbidden,
    Invalid,
    ServiceUnavailable,
    TooManyRequests,
    Unauthorized,
)
from app.core.rate_limit import address_key
from app.core.security import (
    check_new_password,
    create_access_token,
    hash_password,
    verify_password,
)
from app.db.models import Role, User
from app.services.accounts import (
    canonical_login,
    clean_registration,
    close_account,
    commit_account,
    find_by_login,
)
from app.services.password_reset import SUBJECT, create_reset, reset_message, reset_password
from app.services.sessions import (
    close_all_sessions,
    close_session,
    open_session,
    renew_session,
)
from app.services.storage import delete_files

router = APIRouter(prefix="/auth", tags=["auth"])


COOKIE = "verhulst_refresh"
COOKIE_PATH = "/api/v1/auth"


def _set_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        COOKIE,
        token,
        max_age=settings.refresh_token_days * 86_400,
        path=COOKIE_PATH,
        # Fora do alcance de JavaScript, e nunca enviado a partir de outro site.
        httponly=True,
        samesite="strict",
        secure=settings.env == "prod",
    )


def _access(user: User, settings: Settings) -> TokensOut:
    return TokensOut(access_token=create_access_token(user.id, user.token_version, settings))


async def _start(db: AsyncSession, user: User, response: Response, settings: Settings) -> TokensOut:
    token = await open_session(db, user, timedelta(days=settings.refresh_token_days))
    await db.commit()
    _set_cookie(response, token, settings)
    return _access(user, settings)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"


async def _check_password(request: Request, user: User, password: str) -> None:
    """Confirma quem está no teclado antes de uma mudança sensível, com limite de tentativas."""
    await request.app.state.login_limiter.check(f"conta:{user.id}")
    if not await asyncio.to_thread(verify_password, password, user.password_hash):
        raise Invalid("Senha atual incorreta.")


@router.get("/signup")
async def signup_rules(settings: AppSettings) -> SignupOut:
    required = bool(settings.professor_signup_code.get_secret_value())
    return SignupOut(professor_code_required=required)


@router.post("/register", status_code=201)
async def register(
    request: Request, payload: RegisterIn, response: Response, db: Db, settings: AppSettings
) -> TokensOut:
    ip = _client_ip(request)
    await request.app.state.register_limiter.check(address_key(ip))
    expected = settings.professor_signup_code.get_secret_value()
    if payload.role == Role.PROFESSOR and expected:
        # Comparação em tempo constante, para o código não ser descoberto aos poucos.
        given = payload.professor_code.strip().encode()
        if not secrets.compare_digest(given, expected.encode()):
            audit("register.bad_professor_code", ip=ip)
            raise Forbidden("Código de cadastro de professor incorreto.")
    if payload.role == Role.PROFESSOR and payload.email is None:
        raise Invalid("Informe o e-mail.")
    registration = clean_registration(payload.role, payload.registration)
    check_new_password(payload.password, payload.name, registration, payload.email)
    # O argon2 é pesado de propósito; fora do event loop não trava as outras requisições.
    password_hash = await asyncio.to_thread(hash_password, payload.password)
    user = User(
        name=payload.name,
        registration=registration,
        email=payload.email,
        password_hash=password_hash,
        role=payload.role,
    )
    db.add(user)
    await commit_account(db, payload.role)
    await db.refresh(user)
    audit("register", user_id=user.id, role=user.role, ip=ip)
    return await _start(db, user, response, settings)


@router.post("/login")
async def login(
    request: Request, payload: LoginIn, response: Response, db: Db, settings: AppSettings
) -> TokensOut:
    ip = _client_ip(request)
    account = canonical_login(payload.login)
    # Por IP, contra testar muitas contas; por conta, contra um ataque vindo de muitos IPs.
    await request.app.state.login_ip_limiter.check(address_key(ip))
    await request.app.state.login_limiter.check(f"{address_key(ip)}:{account}")
    await request.app.state.login_account_limiter.check(account)
    user = await find_by_login(db, payload.login)
    stored = user.password_hash if user else None
    valid = await asyncio.to_thread(verify_password, payload.password, stored)
    if user is None or not valid:
        audit("login.failed", ip=ip, user_id=user.id if user else None)
        raise Unauthorized("Usuário ou senha incorretos.")
    audit("login", user_id=user.id, ip=ip)
    return await _start(db, user, response, settings)


@router.post("/refresh")
async def refresh(
    response: Response,
    db: Db,
    settings: AppSettings,
    token: Annotated[str | None, Cookie(alias=COOKIE)] = None,
) -> TokensOut:
    if token is None:
        raise Unauthorized("Entre para continuar.")
    user, fresh = await renew_session(db, token)
    if fresh is not None:
        _set_cookie(response, fresh, settings)
    return _access(user, settings)


@router.post("/logout", status_code=204)
async def logout(
    response: Response, db: Db, token: Annotated[str | None, Cookie(alias=COOKIE)] = None
) -> None:
    if token is not None:
        await close_session(db, token)
        await db.commit()
    response.delete_cookie(COOKIE, path=COOKIE_PATH, httponly=True, samesite="strict")


@router.get("/password-reset")
async def password_reset_rules(request: Request) -> PasswordResetOut:
    return PasswordResetOut(available=request.app.state.email is not None)


@router.post("/password-reset", status_code=202)
async def request_password_reset(
    request: Request, payload: PasswordResetRequest, tasks: BackgroundTasks
) -> None:
    """Responde sempre o mesmo, exista a conta ou não.

    A busca da conta e o envio ficam para depois da resposta: assim nem o tempo revela nada.
    """
    if request.app.state.email is None:
        raise ServiceUnavailable("A recuperação por e-mail não está configurada.")
    ip = _client_ip(request)
    await request.app.state.reset_ip_limiter.check(address_key(ip))
    await request.app.state.reset_account_limiter.check(f"login:{canonical_login(payload.login)}")
    tasks.add_task(_send_reset, request.app, payload.login, ip)


async def _send_reset(app: FastAPI, login: str, ip: str) -> None:
    settings: Settings = app.state.settings
    async with app.state.sessions() as db:
        user = await find_by_login(db, login)
        if user is None or user.email is None:
            audit("password_reset.no_recipient", ip=ip, user_id=user.id if user else None)
            return
        try:
            # A mesma conta pode ser pedida por SIAPE, matrícula ou e-mail.
            await app.state.reset_account_limiter.check(f"user:{user.id}")
        except TooManyRequests:
            audit("password_reset.limited", ip=ip, user_id=user.id)
            return
        minutes = settings.reset_link_minutes
        token = await create_reset(db, user, timedelta(minutes=minutes))
    try:
        await app.state.email.send(
            user.email, SUBJECT, reset_message(settings.public_url, token, minutes)
        )
    except Exception as error:
        # Só o tipo: a mensagem do servidor de e-mail costuma trazer o endereço.
        audit("password_reset.send_failed", user_id=user.id, error=type(error).__name__)
        return
    audit("password_reset.sent", ip=ip, user_id=user.id)


@router.post("/password-reset/confirm", status_code=204)
async def confirm_password_reset(request: Request, payload: PasswordResetIn, db: Db) -> None:
    ip = _client_ip(request)
    await request.app.state.login_ip_limiter.check(address_key(ip))
    user = await reset_password(db, payload.token, payload.new_password)
    audit("password_reset.done", user_id=user.id, ip=ip)


@router.get("/me")
async def me(user: SessionUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("/me")
async def update_me(request: Request, payload: AccountPatch, user: SessionUser, db: Db) -> UserOut:
    await _check_password(request, user, payload.current_password)
    registration = clean_registration(user.role, payload.registration)
    # Conta criada pelo professor: nome e matrícula são dados da turma, mantidos por ele.
    if user.created_by_id is not None and (payload.name, registration) != (
        user.name,
        user.registration,
    ):
        raise Forbidden("Peça ao professor para corrigir seu nome ou sua matrícula.")
    if user.role == Role.PROFESSOR and payload.email is None:
        raise Invalid("Informe o e-mail.")
    user.name, user.registration, user.email = payload.name, registration, payload.email
    await commit_account(db, user.role)
    return UserOut.model_validate(user)


@router.put("/me/notices")
async def choose_notices(payload: NoticesIn, user: SessionUser, db: Db) -> UserOut:
    user.muted_notices = sorted(set(payload.muted))
    await db.commit()
    return UserOut.model_validate(user)


@router.post("/me/password")
async def change_password(
    request: Request,
    payload: PasswordIn,
    response: Response,
    user: SessionUser,
    db: Db,
    settings: AppSettings,
) -> TokensOut:
    await _check_password(request, user, payload.current_password)
    if payload.new_password == payload.current_password:
        raise Invalid("Escolha uma senha diferente da atual.")
    check_new_password(payload.new_password, user.name, user.registration, user.email)
    user.password_hash = await asyncio.to_thread(hash_password, payload.new_password)
    user.must_change_password = False
    # Encerra as outras sessões; esta continua com tokens novos.
    user.token_version += 1
    await close_all_sessions(db, user.id)
    audit("password.changed", user_id=user.id)
    return await _start(db, user, response, settings)


@router.post("/me/delete", status_code=204)
async def delete_me(
    request: Request, payload: PasswordProof, user: SessionUser, db: Db, storage: Storage
) -> None:
    await _check_password(request, user, payload.current_password)
    user_id = user.id
    keys = await close_account(db, user)
    audit("account.closed", user_id=user_id)
    await delete_files(storage, keys)
