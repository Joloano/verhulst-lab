#!/usr/bin/env python3
"""Restaura uma cópia feita por backup.py, nesta máquina ou em uma nova, e inicia o sistema.

A cópia é conferida e carregada ao lado dos dados atuais, e só então os substitui. Se algo falhar
antes disso, o sistema continua como estava.
"""

from __future__ import annotations

import argparse
import shutil
import tarfile
import time
import zipfile
from pathlib import Path

from production import (
    DATABASE,
    FILES,
    IN_STORAGE,
    REVISION,
    WAITING,
    Compose,
    Failure,
    add_settings,
    amount,
    finish,
)

COPY = "verhulst_copia"
OLD = "verhulst_anterior"


def open_copy(path: Path) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(path)
        damaged = archive.testzip()
    except (OSError, zipfile.BadZipFile) as error:
        raise Failure(f"Não consegui ler {path}: {error}. Nada foi alterado.") from error
    if damaged or DATABASE not in archive.namelist():
        raise Failure(f"{path} está danificado ou não é uma cópia. Nada foi alterado.")
    return archive


def load_database(compose: Compose, archive: zipfile.ZipFile) -> None:
    compose.sql(f"CREATE DATABASE {COPY}", "postgres")
    restore = ("pg_restore", "-U", "verhulst", "-d", COPY, "--no-owner", "--single-transaction")
    with archive.open(DATABASE) as source:
        with compose.pipe("w", "exec", "-T", "db", *restore) as target:
            shutil.copyfileobj(source, target)
    revision = compose.sql(REVISION, COPY)
    try:
        compose.run("run", "--rm", "--no-deps", "-T", "api", "alembic", "show", revision)
    except Failure as error:
        raise Failure(
            "A cópia veio de uma versão mais nova do sistema. Atualize o código com git pull e "
            f"tente de novo. Nada foi alterado.\n{error}"
        ) from error


def load_files(compose: Compose, archive: zipfile.ZipFile) -> int:
    names = [name for name in archive.namelist() if name.startswith(FILES) and name != FILES]
    with compose.pipe("w", *IN_STORAGE, f"mkdir {WAITING}; tar -xf - -C {WAITING}") as target:
        with tarfile.open(fileobj=target, mode="w|") as files:
            for name in names:
                entry = archive.getinfo(name)
                file = tarfile.TarInfo(name.removeprefix(FILES))
                file.size = entry.file_size
                file.mtime = time.mktime((*entry.date_time, 0, 0, -1))
                with archive.open(name) as content:
                    files.addfile(file, content)
    return len(names)


def clean(compose: Compose) -> None:
    """Apaga o que uma restauração interrompida deixou à espera."""
    compose.sql(f"DROP DATABASE IF EXISTS {COPY} WITH (FORCE)", "postgres")
    compose.run(*IN_STORAGE, f"rm -rf {WAITING}")


def replace_data(compose: Compose, *, files: bool) -> None:
    compose.run("stop", "web", "api")
    compose.sql(f"DROP DATABASE IF EXISTS {OLD} WITH (FORCE)", "postgres")
    # Uma conexão aberta, como um psql esquecido, impediria a troca.
    others = "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'verhulst'"
    # Tudo em uma só transação: não há instante sem banco.
    compose.sql(
        f"{others}; ALTER DATABASE verhulst RENAME TO {OLD}; "
        f"ALTER DATABASE {COPY} RENAME TO verhulst",
        "postgres",
    )
    if files:
        current = f"find . -mindepth 1 -maxdepth 1 ! -name {WAITING} -exec rm -rf {{}} +"
        restored = f"find {WAITING} -mindepth 1 -maxdepth 1 -exec mv {{}} . ';'"
        compose.run(*IN_STORAGE, f"{current}; {restored}; rmdir {WAITING}")
    compose.sql(f"DROP DATABASE {OLD} WITH (FORCE)", "postgres")


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("copy", type=Path, metavar="CÓPIA", help="o .zip feito por backup.py")
    parser.add_argument(
        "--replace", action="store_true", help="apaga os dados que já existem nesta máquina"
    )
    add_settings(parser)
    options = parser.parse_args()
    compose = Compose(options.env_file)

    print("Conferindo a cópia…", flush=True)
    with open_copy(options.copy) as archive:
        print("Iniciando o banco…", flush=True)
        compose.run("up", "--detach", "--wait", "db")
        if (accounts := compose.count_accounts()) and not options.replace:
            raise Failure(
                f"Já existe um sistema aqui, com {amount(accounts, 'conta')}. Para apagar os dados "
                "dele e pôr os da cópia no lugar, rode de novo com --replace."
            )
        uses_s3 = compose.uses_s3()
        if uses_s3 and FILES in archive.namelist():
            print(f"Atenção: envie ao S3 o conteúdo da pasta {FILES} da cópia.")
        elif not uses_s3 and FILES not in archive.namelist():
            print("Atenção: a cópia veio de um sistema com S3 e não traz os arquivos.")
        compose.run("build", quiet=False)

        print("Carregando a cópia…", flush=True)
        clean(compose)
        try:
            load_database(compose, archive)
            files = "os arquivos estão no S3"
            if not uses_s3:
                files = amount(load_files(compose, archive), "arquivo")
        except BaseException:
            clean(compose)
            raise

    print("Trocando os dados e iniciando o sistema…", flush=True)
    replace_data(compose, files=not uses_s3)
    try:
        compose.run("up", "--detach", "--wait")
    except Failure as error:
        raise Failure(
            "Os dados foram restaurados, mas o sistema não iniciou. Veja nos registros dos "
            f"serviços migrate e api o que houve.\n{error}"
        ) from error
    print(f"Pronto, o sistema está no ar. {amount(compose.count_accounts(), 'conta')}; {files}.")


if __name__ == "__main__":
    finish(main)
