from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from pwdlib import PasswordHash

from app.core.config import Settings
from app.core.errors import Invalid, Unauthorized

ALGORITHM = "HS256"

_hasher = PasswordHash.recommended()
# Comparado quando o e-mail não existe, para o tempo de resposta não revelar contas.
_DUMMY_HASH = _hasher.hash("senha-inexistente")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    matches = _hasher.verify(password, password_hash or _DUMMY_HASH)
    return matches and password_hash is not None


def create_access_token(user_id: UUID, version: int, settings: Settings) -> str:
    now = datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "ver": version,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def read_access_token(token: str, settings: Settings) -> tuple[UUID, int]:
    """Devolve o usuário e a versão do token, a comparar com `User.token_version`."""
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],
            options={"require": ["exp", "sub", "ver"]},
        )
        return UUID(claims["sub"]), int(claims["ver"])
    except (jwt.PyJWTError, ValueError) as error:
        raise Unauthorized("Sessão inválida ou expirada. Entre novamente.") from error


# As mais testadas em ataques, além de variações óbvias do contexto.
COMMON_PASSWORDS = frozenset(
    "12345678 123456789 1234567890 11111111 00000000 87654321 password password1 passw0rd "
    "qwertyui qwerty123 qwertyuiop abcd1234 abc12345 iloveyou senha123 senha1234 senhasenha "
    "minhasenha mudar123 trocar123 brasil123 flamengo corinthians professor aluno123 "
    "estudante matematica verhulst verhulst123".split()
)


def check_new_password(password: str, *personal: str | None) -> None:
    lowered = password.lower()
    if lowered in COMMON_PASSWORDS or len(set(lowered)) < 4:
        raise Invalid("Esta senha é fácil de adivinhar. Escolha outra.")
    if any(value and len(value) >= 4 and value.lower() in lowered for value in personal):
        raise Invalid("Não use seu nome, e-mail ou número na senha.")
