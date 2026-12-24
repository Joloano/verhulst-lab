"""Leitura das contas em outro processo, com tempo máximo.

O SymPy segura o interpretador enquanto calcula: uma conta longa pararia a API inteira. Em um
processo à parte, ela só para a si mesma, e basta trocar o processo por outro.
"""

import asyncio
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from multiprocessing import get_all_start_methods, get_context
from multiprocessing.connection import Connection
from typing import Any
from uuid import UUID
from weakref import WeakValueDictionary

from app.services.math_parser import MathParseError, ParsedEquation, parse_equation

TOO_COMPLEX = "Esta conta é complexa demais para ler. Escreva uma forma mais simples."
MEMORY_LIMIT = 512 * 1024 * 1024

# O forkserver já começa com o SymPy carregado, e um processo novo fica pronto na hora.
_context: Any = get_context("forkserver" if "forkserver" in get_all_start_methods() else "spawn")
if _context.get_start_method() == "forkserver":
    _context.set_forkserver_preload(["app.services.math_parser"])


def _serve(connection: Connection) -> None:
    """Laço do processo: calcula o que chega, até a API fechar o outro lado."""
    with suppress(ImportError, ValueError, OSError):  # No Windows, este limite não existe.
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT, MEMORY_LIMIT))
    with suppress(EOFError, OSError, KeyboardInterrupt):
        while True:
            function, arguments = connection.recv()
            try:
                reply = (True, function(*arguments))
            except (MemoryError, RecursionError):
                reply = (False, MathParseError(TOO_COMPLEX))
            except Exception as error:
                reply = (False, error)
            connection.send(reply)


class _Process:
    def __init__(self) -> None:
        self._connection, other = _context.Pipe()
        self._process = _context.Process(target=_serve, args=(other,), name="math", daemon=True)
        self._process.start()
        other.close()

    def ask(self, seconds: float, function: Callable[..., Any], arguments: tuple[Any, ...]) -> Any:
        """Resultado, ou `TimeoutError`; `EOFError` ou `OSError` se o processo caiu."""
        self._connection.send((function, arguments))
        if not self._connection.poll(seconds):
            raise TimeoutError
        return self._connection.recv()

    def close(self) -> None:
        self._process.kill()
        self._process.join()
        self._connection.close()


class MathProcesses:
    """Um processo por thread, criado no primeiro uso. As contas excedentes esperam na fila."""

    def __init__(self, count: int = 2, seconds: float = 5) -> None:
        self._threads = ThreadPoolExecutor(count, thread_name_prefix="math")
        self._own = threading.local()
        self._seconds = seconds
        self._turns: WeakValueDictionary[UUID, asyncio.Lock] = WeakValueDictionary()

    async def run[T](self, owner: UUID, function: Callable[..., T], *arguments: Any) -> T:
        """Executa `function`, que precisa estar no nível de um módulo.

        Cada pessoa ocupa um processo por vez, para não deixar as outras esperando.
        """
        turn = self._turns.get(owner) or asyncio.Lock()
        self._turns[owner] = turn
        async with turn:
            loop = asyncio.get_running_loop()
            result: T = await loop.run_in_executor(self._threads, self._run, function, arguments)
        return result

    def _run(self, function: Callable[..., Any], arguments: tuple[Any, ...]) -> Any:
        for _ in range(2):
            process: _Process = self._own.__dict__.pop("process", None) or _Process()
            try:
                done, result = process.ask(self._seconds, function, arguments)
            except TimeoutError:
                process.close()
                raise MathParseError(TOO_COMPLEX) from None
            except (EOFError, OSError):
                process.close()  # Ele caiu entre uma conta e outra: a segunda volta abre um novo.
                continue
            self._own.process = process
            if not done:
                raise result
            return result
        raise MathParseError(TOO_COMPLEX)


math_processes = MathProcesses()


async def read_latex(latex: str, owner: UUID) -> ParsedEquation:
    """Lê uma equação que `owner` escreveu."""
    return await math_processes.run(owner, parse_equation, latex)
