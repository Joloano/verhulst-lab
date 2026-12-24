from functools import lru_cache
from pathlib import Path
from typing import Literal, Self
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
DEV_DATABASE_PASSWORD = "verhulst_dev"  # noqa: S105
DEV_JWT_SECRET = "dev-only-secret-change-me-in-production"  # noqa: S105


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://verhulst:verhulst_dev@localhost:5433/verhulst"
    cors_origins: list[str] = ["http://localhost:5173"]

    jwt_secret: SecretStr = SecretStr(DEV_JWT_SECRET)
    access_token_minutes: int = 15
    refresh_token_days: int = 14

    # Exigido de quem se cadastra como professor; vazio libera o cadastro em desenvolvimento.
    professor_signup_code: SecretStr = SecretStr("")
    # Domínios aceitos no cabeçalho Host.
    allowed_hosts: list[str] = ["*"]

    # postgres compartilha as contagens entre processos; memory vale só para um.
    rate_limit_backend: Literal["memory", "postgres"] = "memory"

    max_upload_mb: int = 15
    storage_backend: Literal["local", "s3"] = "local"
    storage_dir: Path = Path("storage")
    s3_endpoint_url: str | None = None
    # R2 aceita "auto"; na AWS, use a região do bucket.
    s3_region: str = "us-east-1"
    s3_bucket: str = "verhulst"
    s3_access_key: SecretStr | None = None
    s3_secret_key: SecretStr | None = None

    # Endereço público do sistema, usado nos links enviados por e-mail. Nunca vem do cabeçalho
    # Host, que quem faz o pedido controla.
    public_url: str = "http://localhost:5173"
    # file grava as mensagens em disco, para desenvolvimento; none desliga a recuperação de senha e
    # os avisos.
    email_backend: Literal["none", "file", "smtp"] = "file"
    email_dir: Path = Path("storage/emails")
    email_from: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_security: Literal["starttls", "tls", "none"] = "starttls"
    reset_link_minutes: int = 30
    # Fuso das datas escritas nos e-mails. Nas telas, vale o de quem lê.
    timezone: str = "America/Sao_Paulo"
    notice_interval_seconds: float = 300
    notice_delay_minutes: float = 10

    ocr_provider: Literal["mock", "gemini", "local_onnx"] = "mock"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-flash-lite-latest"

    @model_validator(mode="after")
    def _check_ocr(self) -> Self:
        if self.env == "prod" and self.ocr_provider == "mock":
            raise ValueError("OCR_PROVIDER=mock não pode ser usado em produção")
        if self.ocr_provider == "gemini" and not self.gemini_api_key:
            raise ValueError("OCR_PROVIDER=gemini exige GEMINI_API_KEY")
        return self

    @model_validator(mode="after")
    def _check_timezone(self) -> Self:
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("TIMEZONE precisa ser um fuso como America/Sao_Paulo") from error
        return self

    @model_validator(mode="after")
    def _check_email(self) -> Self:
        if self.email_backend == "smtp" and not (self.smtp_host and self.email_from):
            raise ValueError("EMAIL_BACKEND=smtp exige SMTP_HOST e EMAIL_FROM")
        if self.env != "prod" or self.email_backend == "none":
            return self
        if self.email_backend == "file":
            raise ValueError("EMAIL_BACKEND=file não pode ser usado em produção")
        if self.smtp_security == "none":
            raise ValueError("Em produção, SMTP_SECURITY precisa ser starttls ou tls")
        if not self.public_url.startswith("https://"):
            raise ValueError("Defina PUBLIC_URL com https:// em produção")
        return self

    @model_validator(mode="after")
    def _refuse_insecure_production(self) -> Self:
        """Em produção, uma configuração insegura impede a API de iniciar."""
        if self.env != "prod":
            return self
        secret = self.jwt_secret.get_secret_value()
        if secret == DEV_JWT_SECRET or len(secret) < 32:
            raise ValueError("Defina JWT_SECRET com pelo menos 32 caracteres em produção")
        if len(self.professor_signup_code.get_secret_value()) < 12:
            raise ValueError("Defina PROFESSOR_SIGNUP_CODE com 12 caracteres ou mais em produção")
        if DEV_DATABASE_PASSWORD in self.database_url:
            raise ValueError("Troque a senha padrão do banco em DATABASE_URL")
        if "*" in self.allowed_hosts:
            raise ValueError("Defina ALLOWED_HOSTS com os domínios do sistema em produção")
        return self

    @property
    def email_path(self) -> Path:
        return REPO_ROOT / self.email_dir

    @property
    def storage_path(self) -> Path:
        """Caminhos relativos partem da raiz do repositório, não do diretório atual."""
        return REPO_ROOT / self.storage_dir


@lru_cache
def get_settings() -> Settings:
    return Settings()
