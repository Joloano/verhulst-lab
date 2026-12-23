import hashlib
import secrets
import time
from collections import defaultdict, deque
from datetime import timedelta
from ipaddress import IPv6Address, ip_address, ip_network
from typing import Protocol

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import audit
from app.core.errors import TooManyRequests

MESSAGE = "Muitas tentativas. Aguarde um pouco e tente de novo."


def address_key(host: str) -> str:
    """Chave dos limites por IP. Em IPv6, a menor rede entregue a um cliente é uma /64."""
    try:
        address = ip_address(host)
    except ValueError:
        return host
    if not isinstance(address, IPv6Address):
        return host
    if address.ipv4_mapped is not None:
        return str(address.ipv4_mapped)
    return str(ip_network((address, 64), strict=False))


class RateLimiter(Protocol):
    async def check(self, key: str) -> None:
        """Conta uma tentativa e levanta `TooManyRequests` se ela passar do limite."""


class MemoryRateLimiter:
    """Janela deslizante em memória; vale por processo, não entre réplicas."""

    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)

    async def check(self, key: str) -> None:
        now = time.monotonic()
        if len(self._hits) > 10_000:
            self._hits = defaultdict(
                deque, {k: v for k, v in self._hits.items() if v and v[-1] > now - self.window}
            )
        hits = self._hits[key]
        while hits and hits[0] <= now - self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            raise TooManyRequests(MESSAGE)
        hits.append(now)


# Um único comando: dois processos simultâneos nunca leem a mesma contagem.
_COUNT = text("""
    INSERT INTO rate_limits AS r (key, hits, expires_at) VALUES (:key, 1, now() + :window)
    ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN r.expires_at <= now() THEN 1 ELSE r.hits + 1 END,
        expires_at = CASE WHEN r.expires_at <= now() THEN now() + :window ELSE r.expires_at END
    RETURNING hits
""")
_CLEAN = text("DELETE FROM rate_limits WHERE expires_at <= now()")


class PostgresRateLimiter:
    """Contagem compartilhada entre processos e mantida quando a API reinicia.

    A janela começa na primeira tentativa e zera ao terminar. Perto da virada, podem passar até
    duas vezes o limite, o que basta para conter ataques. Se o banco não responder, vale a
    contagem em memória de cada processo: a proteção enfraquece, mas não some.
    """

    def __init__(self, engine: AsyncEngine, name: str, limit: int, window_seconds: float) -> None:
        self.engine = engine
        self.name = name
        self.limit = limit
        self.window = timedelta(seconds=window_seconds)
        self.fallback = MemoryRateLimiter(limit, window_seconds)

    async def check(self, key: str) -> None:
        # Só o hash: a chave pode conter IP, matrícula ou e-mail.
        digest = hashlib.sha256(f"{self.name}:{key}".encode()).hexdigest()
        try:
            async with self.engine.begin() as connection:
                hits = await connection.scalar(_COUNT, {"key": digest, "window": self.window})
                if secrets.randbelow(200) == 0:
                    await connection.execute(_CLEAN)
        except (SQLAlchemyError, OSError, TimeoutError) as error:
            audit("rate_limit.unavailable", limiter=self.name, error=type(error).__name__)
            await self.fallback.check(key)
            return
        if hits > self.limit:
            raise TooManyRequests(MESSAGE)
