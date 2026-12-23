import time
from collections import defaultdict, deque

from app.core.errors import TooManyRequests


class RateLimiter:
    """Janela deslizante em memória; vale por processo, não entre réplicas."""

    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        if len(self._hits) > 10_000:
            self._hits = defaultdict(
                deque, {k: v for k, v in self._hits.items() if v and v[-1] > now - self.window}
            )
        hits = self._hits[key]
        while hits and hits[0] <= now - self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            raise TooManyRequests("Muitas tentativas. Aguarde um pouco e tente de novo.")
        hits.append(now)
