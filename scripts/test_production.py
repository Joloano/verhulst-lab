#!/usr/bin/env python3
"""Monta as imagens de produção, sobe o sistema do zero e confere o que só elas têm.

Precisa só do Docker. Usa um projeto à parte, com porta e segredos próprios, e o apaga no fim: os
dados e os contêineres de um sistema já instalado nesta máquina não são tocados.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from dataclasses import dataclass
from email.message import Message
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
PROJECT = "verhulst-teste"
PROFESSOR_CODE = "codigo-da-escola-de-teste"
PASSWORD = "senha-de-teste-1"
SHEET = ROOT / "frontend/e2e/fixtures/lista-1.pdf"
# A segunda equação da lista: dP/dt = rP(1 - P/K) - h.
EQUATION = ROOT / "frontend/e2e/fixtures/equacao.png"


class Failure(Exception):
    pass


def check(what: str, ok: object) -> None:
    print(f"  {'ok   ' if ok else 'FALHA'} {what}", flush=True)
    if not ok:
        raise Failure(what)


@dataclass
class Reply:
    status: int
    headers: Message
    body: bytes

    @property
    def data(self) -> Any:
        return json.loads(self.body)


class Installation:
    """Um servidor com o sistema: o Compose de produção, com projeto e segredos próprios."""

    def __init__(self, folder: Path, *, local_ocr: bool) -> None:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port: int = probe.getsockname()[1]
        self.settings = folder / "teste.env"
        # Com o Gemini, nenhuma equação é lida aqui: a API só recusa iniciar sem uma chave.
        reader = (
            "OCR_PROVIDER=local_onnx\nBACKEND_EXTRAS=s3,local-ocr\n"
            if local_ocr
            else "OCR_PROVIDER=gemini\nGEMINI_API_KEY=chave-de-teste\n"
        )
        self.settings.write_text(
            f"POSTGRES_PASSWORD={secrets.token_hex(16)}\n"
            f"JWT_SECRET={secrets.token_urlsafe(48)}\n"
            f"PROFESSOR_SIGNUP_CODE={PROFESSOR_CODE}\n"
            'ALLOWED_HOSTS=["localhost"]\n'
            f"PUBLIC_URL=https://localhost\nWEB_PORT={self.port}\n{reader}",
            "utf-8",
        )

    def compose(self, *arguments: str, quiet: bool = True) -> str:
        files = ("-p", PROJECT, "-f", str(ROOT / "docker-compose.prod.yml"))
        command = ["docker", "compose", *files, "--env-file", str(self.settings), *arguments]
        result = subprocess.run(command, capture_output=quiet, text=True, encoding="utf-8")
        if result.returncode != 0:
            if quiet:
                print(result.stdout, result.stderr, sep="\n", file=sys.stderr)
            raise Failure(f"docker compose {' '.join(arguments)}")
        return result.stdout or ""

    def remove(self) -> None:
        self.compose("down", "--volumes", "--remove-orphans")

    def request(
        self,
        method: str,
        path: str,
        *,
        token: str = "",
        data: bytes | None = None,
        kind: str = "application/json",
    ) -> Reply:
        headers = {"Content-Type": kind} if data is not None else {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        url = f"http://localhost:{self.port}{path}"
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return Reply(response.status, response.headers, response.read())
        except urllib.error.HTTPError as error:
            return Reply(error.code, error.headers, error.read())

    def get(self, path: str, token: str = "") -> Reply:
        return self.request("GET", path, token=token)

    def post(self, path: str, body: dict[str, Any], token: str = "") -> Reply:
        data = json.dumps(body).encode()
        return self.request("POST", f"/api/v1{path}", token=token, data=data)

    def upload(self, path: str, field: str, file: Path, token: str, **others: str) -> Reply:
        """Envia um arquivo e os demais campos de um formulário."""
        boundary = secrets.token_hex(16)
        opening = f"--{boundary}\r\nContent-Disposition: form-data; name="
        texts = "".join(f'{opening}"{name}"\r\n\r\n{text}\r\n' for name, text in others.items())
        kind = mimetypes.guess_type(file.name)[0]
        start = f'{texts}{opening}"{field}"; filename="{file.name}"\r\nContent-Type: {kind}\r\n\r\n'
        return self.request(
            "POST",
            f"/api/v1{path}",
            token=token,
            data=start.encode() + file.read_bytes() + f"\r\n--{boundary}--\r\n".encode(),
            kind=f"multipart/form-data; boundary={boundary}",
        )


def check_database(site: Installation) -> None:
    current = site.compose("exec", "-T", "api", "alembic", "current")
    check("as migrações rodaram em um banco vazio", "(head)" in current)


def check_page(site: Installation) -> None:
    page = site.get("/")
    check("a página abre", page.status == 200 and b'<div id="root">' in page.body)
    check("a página nunca fica em cache", "no-cache" in page.headers["Cache-Control"])
    check("a página traz a política de segurança", page.headers["Content-Security-Policy"])
    script = re.search(rb'src="(/assets/index-[^"]+\.js)"', page.body)
    check("o programa da página existe", script and site.get(script[1].decode()).status == 200)

    names = site.compose("exec", "-T", "web", "ls", "/usr/share/nginx/html/assets").split()
    modules = [name for name in names if name.endswith(".mjs")]
    check("o leitor de PDF está na imagem", modules)
    for name in modules:
        module = site.get(f"/assets/{name}")
        # Com outro tipo, o navegador se recusa a executá-lo, por causa do nosniff.
        served = module.headers["Content-Type"]
        check(f"{name} é servido como programa", served == "application/javascript")
    check(
        "um arquivo que não existe mais dá 404", site.get("/assets/Mural-antigo.js").status == 404
    )


def check_api(site: Installation) -> str:
    """Devolve a sessão do professor, para o que vier depois."""
    check("/health responde pelo nginx", site.get("/health").data == {"status": "ok"})
    person = {
        "name": "Helena Duarte",
        "role": "PROFESSOR",
        "registration": "1234567",
        "email": "helena@example.com",
        "password": PASSWORD,
        "professor_code": "errado",
    }
    refused = site.post("/auth/register", person)
    check("o cadastro de professor exige o código", refused.status == 403)
    account = site.post("/auth/register", {**person, "professor_code": PROFESSOR_CODE})
    check("o professor se cadastra", account.status == 201)
    token = str(account.data["access_token"])
    classroom = site.post("/classrooms", {"title": "EDO I"}, token).data["id"]

    exercises = f"/classrooms/{classroom}/exercises"
    exercise = site.upload(exercises, "file", SHEET, token, title="Lista 1")
    check("um exercício é publicado com um PDF", exercise.status == 201)
    file = f"/api/v1/attachments/{exercise.data['attachments'][0]['id']}/file"
    check("o PDF volta igual", site.get(file, token).body == SHEET.read_bytes())
    check("o PDF só abre com a sessão", site.get(file).status == 401)
    return token


def check_local_reader(site: Installation, token: str) -> None:
    # O contêiner é somente leitura: sem os modelos na imagem, a leitura falharia.
    reading = site.upload("/ocr/equation", "image", EQUATION, token)
    parsed = (reading.data.get("parsed_math") or {}).get("rhs_expression", "")
    # Este leitor confunde o 1 em itálico com I, como avisa o README.
    expected = parsed.replace("I", "1") == "r * P * (1 - P / K) - h"
    check(f"o leitor local entende a equação: {parsed or reading.data}", expected)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0] if __doc__ else None)
    parser.add_argument("--no-build", action="store_true", help="usa as imagens já montadas")
    parser.add_argument("--local-ocr", action="store_true", help="testa também o leitor local")
    options = parser.parse_args()

    with tempfile.TemporaryDirectory(prefix="verhulst-teste-") as folder:
        site = Installation(Path(folder), local_ocr=options.local_ocr)
        try:
            # O que uma execução interrompida deixou atrapalharia esta.
            site.remove()
            if not options.no_build:
                site.compose("build", quiet=False)
            print("Instalação do zero", flush=True)
            site.compose("up", "--detach", "--wait")
            check_database(site)
            check_page(site)
            token = check_api(site)
            if options.local_ocr:
                check_local_reader(site, token)
        except Failure as failure:
            print(f"\nPRODUÇÃO: FALHOU em “{failure}”\n", file=sys.stderr)
            print(site.compose("logs", "--tail", "60"), file=sys.stderr)
            return 1
        finally:
            site.remove()
    print("\nPRODUÇÃO: tudo certo")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
