#!/usr/bin/env python3
"""Copia o banco e os arquivos do sistema em produção, sem tirá-lo do ar.

Cada cópia é um .zip completo, com a data e a versão do sistema no nome. As mais antigas só são
apagadas depois que a nova termina e é conferida.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import tarfile
import time
import zipfile
from datetime import datetime
from pathlib import Path

from production import (
    DATABASE,
    FILES,
    IN_STORAGE,
    ROOT,
    WAITING,
    Compose,
    Failure,
    add_settings,
    amount,
    finish,
    version,
)

BLOCK = 1024 * 1024
FOLDER = ROOT / "backups"
NAME = re.compile(r"verhulst-\d{4}-\d\d-\d\d-\d{6}(-[0-9a-f]+)?\.zip")
# Sessões e links de recuperação ficam de fora: restaurados, voltariam a valer.
TEMPORARY = ("refresh_sessions", "password_resets", "rate_limits")


def entry(name: str, modified: float) -> zipfile.ZipInfo:
    return zipfile.ZipInfo(name, time.localtime(modified)[:6])


def copy_database(compose: Compose, archive: zipfile.ZipFile) -> None:
    skipped = [f"--exclude-table-data={table}" for table in TEMPORARY]
    dump = ("pg_dump", "-U", "verhulst", "--format=custom", "--no-owner", *skipped, "verhulst")
    with compose.pipe("r", "exec", "-T", "db", *dump) as source:
        with archive.open(entry(DATABASE, time.time()), "w", force_zip64=True) as target:
            shutil.copyfileobj(source, target, BLOCK)


def copy_files(compose: Compose, archive: zipfile.ZipFile) -> int:
    # Se falta a imagem, o Compose a monta aqui. No comando seguinte, isso se misturaria ao tar.
    compose.run(*IN_STORAGE, "true")
    # O tar termina com 1 se algo mudou durante a leitura, o que é normal com o sistema no ar.
    command = f"tar --exclude=./{WAITING} -cf - . || [ $? -eq 1 ]"
    archive.writestr(entry(FILES, time.time()), "")
    copied = 0
    with compose.pipe("r", *IN_STORAGE, command) as source:
        with tarfile.open(fileobj=source, mode="r|") as files:
            for file in files:
                content = files.extractfile(file)
                if content is None:
                    continue  # Uma pasta: volta junto com o que há nela.
                copy = entry(FILES + file.name.removeprefix("./"), file.mtime)
                with archive.open(copy, "w", force_zip64=True) as target:
                    shutil.copyfileobj(content, target, BLOCK)
                copied += 1
        # O tar completa o último bloco com zeros, e fechar antes disso o interromperia.
        while source.read(BLOCK):
            pass
    return copied


def make_copy(compose: Compose, folder: Path) -> Path:
    try:
        accounts = compose.count_accounts()
    except Failure as error:
        raise Failure(f"O banco não respondeu. O sistema está no ar?\n{error}") from error

    # As cópias têm dados pessoais: só quem as cria pode ler.
    previous = os.umask(0o077)
    unfinished = folder / "em-andamento.zip"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(unfinished, "w") as archive:
            print("Copiando o banco…", flush=True)
            copy_database(compose, archive)
            if compose.uses_s3():
                files = "os arquivos estão no S3"
            else:
                # Depois do banco: cada arquivo é gravado antes do seu registro, e nenhum faltará.
                print("Copiando os arquivos…", flush=True)
                files = amount(copy_files(compose, archive), "arquivo")
        with zipfile.ZipFile(unfinished) as archive:
            if archive.testzip():
                raise Failure("A cópia não pôde ser lida de volta. Confira o disco.")
        copy = folder / name_now()
        unfinished.replace(copy)
    finally:
        unfinished.unlink(missing_ok=True)
        # Quem atualiza o sistema baixa o código em seguida, e as imagens precisam lê-lo.
        os.umask(previous)

    size = f"{copy.stat().st_size / 1e6:.1f} MB".replace(".", ",")
    print(f"Cópia pronta: {copy}\n{amount(accounts, 'conta')}; {files}; {size}.")
    return copy


def name_now() -> str:
    """A data e a versão, para voltar a ela se uma atualização der problema."""
    try:
        code = f"-{version()}"
    except (Failure, OSError):
        code = ""  # O código não veio pelo Git, ou o Git não está instalado.
    return f"verhulst-{datetime.now():%Y-%m-%d-%H%M%S}{code}.zip"


def discard_old(folder: Path, keep: int) -> int:
    """Conta as cópias, e não os dias: se elas pararem de ser feitas, as últimas ficam."""
    old = sorted(path for path in folder.iterdir() if NAME.fullmatch(path.name))[:-keep]
    for copy in old:
        copy.unlink()
    return len(old)


def positive(text: str) -> int:
    number = int(text)
    if number < 1:
        raise argparse.ArgumentTypeError("guarde ao menos uma cópia")
    return number


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument(
        "--folder", type=Path, default=FOLDER, metavar="PASTA", help="padrão: backups"
    )
    parser.add_argument(
        "--keep", type=positive, default=14, metavar="N", help="cópias guardadas (padrão: 14)"
    )
    add_settings(parser)
    options = parser.parse_args()
    compose = Compose(options.env_file)
    make_copy(compose, options.folder)
    if compose.count_accounts() == 0:
        # Se os dados sumirem do servidor, as cópias diárias não podem apagar as boas.
        raise Failure("O sistema não tem nenhuma conta. Nenhuma cópia antiga foi apagada.")
    if discarded := discard_old(options.folder, options.keep):
        print(f"Cópias antigas apagadas: {discarded}.")


if __name__ == "__main__":
    finish(main)
