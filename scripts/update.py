#!/usr/bin/env python3
"""Atualiza o sistema em produção para a versão mais nova, com uma cópia dos dados antes.

O `docker compose up` sozinho tira a API do ar antes de mudar o banco. Aqui, as imagens e o banco
são preparados primeiro: se algo falhar até a troca, a versão atual continua atendendo.
"""

from __future__ import annotations

import argparse
import os
from contextlib import suppress

from backup import FOLDER, make_copy
from production import REVISION, ROOT, Compose, Failure, add_settings, finish, git, version


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    add_settings(parser)
    options = parser.parse_args()
    compose = Compose(options.env_file)

    copy = make_copy(compose, FOLDER)
    old, revision = version(), compose.sql(REVISION)

    print("Baixando a nova versão…", flush=True)
    try:
        # Depois de voltar a uma versão antiga, o Git não está em nenhum ramo.
        git("checkout", "main")
        git("pull", "--ff-only")
        compose.run("build", quiet=False)
        print("Aplicando as mudanças no banco…", flush=True)
        compose.run("run", "--rm", "-T", "migrate")
    except BaseException as error:
        # O código e as imagens voltam a ser os do sistema que está no ar.
        if version() != old:
            git("checkout", old)
            with suppress(Failure):
                compose.run("build")
        if isinstance(error, Failure):
            raise Failure(f"A versão atual continua no ar.\n{error}") from error
        raise

    print("Trocando a versão…", flush=True)
    if compose.sql(REVISION) == revision:
        back = "docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait"
        lost = "O banco não mudou, então nada se perde."
    else:
        python = "python" if os.name == "nt" else "python3"
        back = f"{python} scripts/restore.py {copy.relative_to(ROOT)} --replace"
        lost = "O que foi feito depois da cópia se perde."
    way_back = f"Para voltar à anterior:\n\n  git checkout {old}\n  {back}\n\n{lost}"
    if version() == old:
        way_back = "Não havia uma versão mais nova."
    try:
        compose.run("up", "--detach", "--wait")
    except Failure as error:
        raise Failure(f"A nova versão não iniciou. {way_back}\n\n{error}") from error
    print(f"Pronto: a versão {version()} está no ar. {way_back}")


if __name__ == "__main__":
    finish(main)
