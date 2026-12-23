class AppError(Exception):
    """Erro esperado, convertido em resposta HTTP com mensagem para o usuário."""

    status = 400

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class Unauthorized(AppError):
    status = 401


class Forbidden(AppError):
    status = 403


class NotFound(AppError):
    status = 404


class Conflict(AppError):
    status = 409


class PayloadTooLarge(AppError):
    status = 413


class Invalid(AppError):
    status = 422


class TooManyRequests(AppError):
    status = 429


class BadGateway(AppError):
    status = 502


class ServiceUnavailable(AppError):
    status = 503
