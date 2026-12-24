import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import (
    auth,
    classrooms,
    content,
    conversations,
    drafts,
    graphs,
    lessons,
    math,
    notebooks,
    ocr,
    rounds,
    students,
)
from app.core.audit import audit, start_logging
from app.core.config import Settings, get_settings
from app.core.errors import AppError, ServiceUnavailable
from app.core.hardening import BodyLimit, HostCheck, SecurityHeaders, handle_validation_error
from app.core.rate_limit import MemoryRateLimiter, PostgresRateLimiter, RateLimiter
from app.services.email import build_email_sender
from app.services.math_process import read_latex
from app.services.notices import watch_notices
from app.services.ocr import build_ocr_provider
from app.services.storage import build_storage

start_logging()

# Um banco que aceita a conexão e não responde também conta como parado.
HEALTH_TIMEOUT = 3


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)

    # Conexões próprias: esperar pelas do pool principal, já com uma em uso, poderia travar a API.
    limiter_engine = create_async_engine(
        settings.database_url,
        pool_size=3,
        max_overflow=2,
        pool_timeout=2,
        connect_args={"timeout": 2, "command_timeout": 2},
    )

    def limiter(name: str, limit: int, window_seconds: float) -> RateLimiter:
        if settings.rate_limit_backend == "postgres":
            return PostgresRateLimiter(limiter_engine, name, limit, window_seconds)
        return MemoryRateLimiter(limit, window_seconds)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        # A primeira conta da turma não espera o SymPy carregar.
        await read_latex("y'=y", uuid4())
        sender = application.state.email
        notices = sender and asyncio.create_task(watch_notices(engine, sender, settings))
        yield
        if notices:
            notices.cancel()
            with suppress(asyncio.CancelledError):
                await notices
        await engine.dispose()
        await limiter_engine.dispose()

    production = settings.env == "prod"
    app = FastAPI(
        title="Verhulst Lab API",
        version="1.0.0",
        lifespan=lifespan,
        # A descrição completa da API só ajuda quem desenvolve.
        openapi_url=None if production else "/openapi.json",
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.limiter_engine = limiter_engine
    app.state.sessions = async_sessionmaker(engine, expire_on_commit=False)
    app.state.storage = build_storage(settings)
    app.state.ocr = build_ocr_provider(settings)
    app.state.email = build_email_sender(settings)
    app.state.ocr_limiter = limiter("ocr", 20, 60)
    app.state.login_limiter = limiter("login", 10, 60)
    # Uma escola inteira pode sair pelo mesmo IP: os limites por IP são folgados.
    app.state.login_ip_limiter = limiter("login_ip", 120, 60)
    app.state.login_account_limiter = limiter("login_account", 30, 900)
    app.state.reset_ip_limiter = limiter("reset_ip", 60, 3600)
    app.state.reset_account_limiter = limiter("reset_account", 5, 3600)
    app.state.register_limiter = limiter("register", 100, 3600)
    app.state.math_limiter = limiter("math", 240, 60)
    app.state.message_limiter = limiter("message", 30, 60)
    app.state.upload_limiter = limiter("upload", 40, 600)
    app.state.join_limiter = limiter("join", 10, 60)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.add_middleware(HostCheck, allowed_hosts=settings.allowed_hosts)
    # Folga para os demais campos do formulário, além do arquivo.
    app.add_middleware(BodyLimit, upload_limit=(settings.max_upload_mb + 1) * 1024 * 1024)
    app.add_middleware(SecurityHeaders, hsts=production)
    app.add_exception_handler(RequestValidationError, handle_validation_error)  # type: ignore[arg-type]

    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, error: AppError) -> JSONResponse:
        return JSONResponse({"detail": error.detail}, status_code=error.status)

    for module in (
        auth,
        classrooms,
        content,
        conversations,
        drafts,
        graphs,
        lessons,
        math,
        notebooks,
        ocr,
        rounds,
        students,
    ):
        app.include_router(module.router, prefix="/api/v1")

    @app.get("/health", tags=["infra"])
    async def health() -> dict[str, str]:
        """Pronto para atender: a API e o banco respondem. O nginx a publica para monitores."""
        try:
            async with asyncio.timeout(HEALTH_TIMEOUT), engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
        except Exception as error:
            audit("database.unavailable", error=type(error).__name__)
            raise ServiceUnavailable("O banco de dados não respondeu.") from error
        return {"status": "ok"}

    return app


app = create_app()
