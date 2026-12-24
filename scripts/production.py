"""O sistema em produção, visto pelos scripts que o copiam, restauram e testam."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import IO

ROOT = Path(__file__).resolve().parent.parent
# Dentro da cópia: o banco no formato do pg_dump e os arquivos com os nomes que têm no volume.
DATABASE = "banco.dump"
FILES = "arquivos/"
# Onde os arquivos de uma cópia esperam, dentro do volume, até a hora da troca.
WAITING = ".copia"
# A última mudança aplicada ao banco.
REVISION = "SELECT version_num FROM alembic_version"
# Começo de um comando no volume de arquivos. Funciona mesmo com a API parada.
IN_STORAGE = ("run", "--rm", "--no-deps", "-T", "-w", "/srv/storage", "api", "sh", "-ec")


class Failure(Exception):
    """Interrompe o script. A mensagem é para quem o está usando."""


def reason(errors: str) -> str:
    """O erro de um comando, sem as linhas em que o Compose conta o andamento."""
    progress = re.compile(r"\s*(Container|Network|Volume|Image) ")
    return "\n".join(line for line in errors.splitlines() if not progress.match(line)).strip()


class Compose:
    def __init__(self, settings: Path) -> None:
        if not shutil.which("docker"):
            raise Failure("O Docker não está instalado, ou não está no PATH.")
        if not settings.is_file():
            raise Failure(f"O arquivo {settings} não existe. Veja “Em produção” no README.")
        file = ROOT / "docker-compose.prod.yml"
        self.base = ["docker", "compose", "-f", str(file), "--env-file", str(settings)]

    def run(self, *arguments: str, quiet: bool = True) -> str:
        """Roda um comando e devolve o que ele escreveu; sem `quiet`, mostra o andamento."""
        result = subprocess.run(
            [*self.base, *arguments],
            stdin=subprocess.DEVNULL,
            capture_output=quiet,
            encoding="utf-8",
            errors="replace",
        )
        if result.returncode != 0:
            raise Failure(reason(result.stderr or "") or f"“{' '.join(arguments)}” falhou.")
        return result.stdout or ""

    @contextmanager
    def pipe(self, mode: str, *arguments: str) -> Iterator[IO[bytes]]:
        """A saída (`r`) ou a entrada (`w`) de um comando, sem guardar tudo na memória."""
        with tempfile.TemporaryFile() as errors:
            process = subprocess.Popen(
                [*self.base, *arguments],
                stdin=subprocess.PIPE if mode == "w" else subprocess.DEVNULL,
                stdout=subprocess.PIPE if mode == "r" else subprocess.DEVNULL,
                stderr=errors,
            )
            stream = process.stdout if mode == "r" else process.stdin
            assert stream
            try:
                with process:
                    yield stream
            except (BrokenPipeError, tarfile.ReadError) as error:
                # Se o comando falhou no meio, o erro dele explica melhor.
                if process.returncode == 0 and mode == "r":
                    raise Failure(f"Não consegui ler a resposta do Docker: {error}") from error
            if process.returncode != 0:
                errors.seek(0)
                raise Failure(reason(errors.read().decode(errors="replace")))

    def sql(self, statement: str, database: str = "verhulst") -> str:
        psql = ("psql", "-U", "verhulst", "-d", database, "-v", "ON_ERROR_STOP=1", "-Atqc")
        return self.run("exec", "-T", "db", *psql, statement).strip()

    def count_accounts(self) -> int:
        """Zero também quando as tabelas ainda não existem."""
        if self.sql("SELECT to_regclass('public.users')") != "users":
            return 0
        return int(self.sql("SELECT count(*) FROM users"))

    def uses_s3(self) -> bool:
        api = json.loads(self.run("config", "--format", "json"))["services"]["api"]
        return bool(api["environment"]["STORAGE_BACKEND"] == "s3")


def amount(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def git(*arguments: str, folder: Path = ROOT) -> str:
    result = subprocess.run(
        ["git", "-C", str(folder), *arguments],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if result.returncode != 0:
        raise Failure(result.stderr.strip())
    return result.stdout.strip()


def version(folder: Path = ROOT) -> str:
    return git("rev-parse", "--short", "HEAD", folder=folder)


def add_settings(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--env-file",
        type=Path,
        default=ROOT / ".env.prod",
        metavar="ARQUIVO",
        help="configuração do sistema (padrão: .env.prod)",
    )


def finish(main: Callable[[], None]) -> None:
    """Roda o script. Em caso de falha, explica e termina com erro, para o agendador perceber."""
    try:
        main()
    except (Failure, OSError) as error:
        sys.exit(f"\nNão deu certo. {error}")
