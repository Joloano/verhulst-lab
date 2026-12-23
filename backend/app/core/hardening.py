"""Proteções que valem para toda requisição."""

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

JSON_LIMIT = 256 * 1024
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    # A API só devolve dados: nada do que ela responde deve executar ou carregar recursos.
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
}


class SecurityHeaders:
    def __init__(self, app: ASGIApp, *, hsts: bool) -> None:
        self.app = app
        self.headers = dict(HEADERS)
        if hsts:
            self.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # A documentação interativa carrega scripts; ela só existe fora de produção.
        if scope["type"] != "http" or scope["path"] in ("/docs", "/redoc"):
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in self.headers.items():
                    headers.setdefault(name, value)
                # Dados pessoais não ficam em caches, salvo quando a rota define outra regra.
                headers.setdefault("Cache-Control", "no-store")
            await send(message)

        await self.app(scope, receive, send_with_headers)


class HostCheck(TrustedHostMiddleware):
    """Só os domínios do sistema, salvo na verificação de saúde.

    Quem a consulta de dentro do servidor usa o endereço do contêiner, que não é um domínio.
    """

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"] == "/health":
            await self.app(scope, receive, send)
        else:
            await super().__call__(scope, receive, send)


class _TooLarge(Exception):
    pass


class BodyLimit:
    """Corta corpos grandes durante a leitura, sem confiar no Content-Length."""

    def __init__(self, app: ASGIApp, *, upload_limit: int) -> None:
        self.app = app
        self.upload_limit = upload_limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        content_type = dict(scope["headers"]).get(b"content-type", b"")
        is_upload = content_type.startswith(b"multipart/form-data")
        limit = self.upload_limit if is_upload else JSON_LIMIT
        received = 0
        started = False
        exceeded = False

        async def limited_receive() -> Message:
            nonlocal received, exceeded
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                exceeded = True
                raise _TooLarge
            return message

        async def replacing_send(message: Message) -> None:
            nonlocal started
            # O framework converte a exceção em 400; aqui ela volta a ser 413.
            if exceeded and not started:
                return
            started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, replacing_send)
        except _TooLarge:
            if started:
                raise
        if exceeded and not started:
            response = JSONResponse({"detail": "O envio passa do limite."}, status_code=413)
            await response(scope, receive, send)


async def handle_validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
    """Omite o valor recebido, que o FastAPI devolveria: ele pode ser uma senha."""
    detail = [{"loc": item["loc"], "msg": item["msg"]} for item in error.errors()]
    return JSONResponse({"detail": detail}, status_code=422)
