#!/usr/bin/env python3
"""Monta as imagens de produção e confere a instalação, a cópia, a restauração e a atualização.

Precisa só do Docker e do Git. Usa um projeto à parte, com porta e segredos próprios, e o apaga no
fim: os dados e os contêineres de um sistema já instalado nesta máquina não são tocados.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import secrets
import shutil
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

from production import IN_STORAGE, REVISION, ROOT, Compose, Failure, git, version

PROJECT = "verhulst-teste"
PROFESSOR_CODE = "codigo-da-escola-de-teste"
PASSWORD = "senha-de-teste-1"
SHEET = ROOT / "frontend/e2e/fixtures/lista-1.pdf"
# A segunda equação da lista: dP/dt = rP(1 - P/K) - h.
EQUATION = ROOT / "frontend/e2e/fixtures/equacao.png"


Script = subprocess.CompletedProcess[str]


def check(what: str, ok: object, script: Script | None = None) -> None:
    print(f"  {'ok   ' if ok else 'FALHA'} {what}", flush=True)
    if not ok:
        raise Failure(f"{what}\n{script.stdout}\n{script.stderr}" if script else what)


def run(command: list[str], folder: Path) -> Script:
    environment = {**os.environ, "PYTHONUTF8": "1"}
    return subprocess.run(
        command, cwd=folder, capture_output=True, encoding="utf-8", env=environment
    )


@dataclass
class Reply:
    status: int
    headers: Message
    body: bytes

    @property
    def data(self) -> Any:
        return json.loads(self.body)


class Installation(Compose):
    """Um servidor com o sistema: o Compose de produção, com segredos próprios."""

    def __init__(self, folder: Path, *, local_ocr: bool = False) -> None:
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
        super().__init__(self.settings)

    def remove(self) -> None:
        self.run("down", "--volumes", "--remove-orphans")

    def script(self, name: str, *arguments: str) -> Script:
        """Roda um dos scripts como quem administra este servidor."""
        script = str(ROOT / "scripts" / name)
        return run([sys.executable, script, "--env-file", str(self.settings), *arguments], ROOT)

    def sign_in(self) -> str:
        reply = self.post("/auth/login", {"login": "1234567", "password": PASSWORD})
        return str(reply.data["access_token"]) if reply.status == 200 else ""

    def exercises(self) -> list[str]:
        token = self.sign_in()
        classroom = self.get("/api/v1/classrooms", token).data[0]["id"]
        feed = self.get(f"/api/v1/classrooms/{classroom}/feed", token).data["items"]
        return sorted(item["title"] for item in feed)

    def publish(self, title: str, token: str) -> Reply:
        classroom = self.get("/api/v1/classrooms", token).data[0]["id"]
        path = f"/classrooms/{classroom}/exercises"
        return self.upload(path, "file", SHEET, token, title=title)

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
    current = site.run("exec", "-T", "api", "alembic", "current")
    check("as migrações rodaram em um banco vazio", "(head)" in current)


def check_page(site: Installation) -> None:
    page = site.get("/")
    check("a página abre", page.status == 200 and b'<div id="root">' in page.body)
    check("a página nunca fica em cache", "no-cache" in page.headers["Cache-Control"])
    check("a página traz a política de segurança", page.headers["Content-Security-Policy"])
    script = re.search(rb'src="(/assets/index-[^"]+\.js)"', page.body)
    check("o programa da página existe", script and site.get(script[1].decode()).status == 200)

    names = site.run("exec", "-T", "web", "ls", "/usr/share/nginx/html/assets").split()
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


def check_api(site: Installation) -> tuple[str, str]:
    """Devolve a sessão do professor e o endereço do PDF que ele publicou."""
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
    site.post("/classrooms", {"title": "EDO I"}, token)
    exercise = site.publish("Lista 1", token)
    check("um exercício é publicado com um PDF", exercise.status == 201)
    file = f"/api/v1/attachments/{exercise.data['attachments'][0]['id']}/file"
    check("o PDF volta igual", site.get(file, token).body == SHEET.read_bytes())
    check("o PDF só abre com a sessão", site.get(file).status == 401)
    return token, file


def check_local_reader(site: Installation, token: str) -> None:
    # O contêiner é somente leitura: sem os modelos na imagem, a leitura falharia.
    reading = site.upload("/ocr/equation", "image", EQUATION, token)
    parsed = (reading.data.get("parsed_math") or {}).get("rhs_expression", "")
    # Este leitor confunde o 1 em itálico com I, como avisa o README.
    expected = parsed.replace("I", "1") == "r * P * (1 - P / K) - h"
    check(f"o leitor local entende a equação: {parsed or reading.data}", expected)


def check_backup(site: Installation, folder: Path) -> Path:
    # Como em uma instalação antiga, cujas imagens tinham outro nome.
    run(["docker", "image", "rm", "--force", f"{PROJECT}-api"], ROOT)
    for _ in range(2):
        made = site.script("backup.py", "--folder", str(folder), "--keep", "1")
        check("uma cópia é feita com o sistema no ar", made.returncode == 0, made)
    copies = list(folder.iterdir())
    check("a mais antiga é apagada", len(copies) == 1 and copies[0].name in made.stdout, made)
    check("a data está no nome", re.match(r"verhulst-\d{4}-\d\d-\d\d-\d{6}", copies[0].name))

    refused = site.script("restore.py", str(copies[0]))
    check(
        "restaurar por cima de um sistema exige --replace", "--replace" in refused.stderr, refused
    )
    damaged = folder / "danificada.zip"
    content = bytearray(copies[0].read_bytes())
    content[len(content) // 2] ^= 1
    damaged.write_bytes(content)
    refused = site.script("restore.py", str(damaged), "--replace")
    check("uma cópia danificada é recusada", "Nada foi alterado" in refused.stderr, refused)
    check("o sistema continuou no ar", site.get("/health").status == 200)
    return copies[0]


def check_restore(site: Installation, copy: Path, file: str) -> None:
    restored = site.script("restore.py", str(copy))
    check("a cópia volta em uma máquina limpa", restored.returncode == 0, restored)
    token = site.sign_in()
    check("o professor entra com a mesma senha", token)
    check("o PDF volta igual", site.get(file, token).body == SHEET.read_bytes())
    check("novos arquivos são aceitos", site.publish("Lista 2", token).status == 201)


def release(origin: Path, revision: str, change: str) -> None:
    """Publica uma versão com uma mudança no banco."""
    (origin / "backend/alembic/versions/teste.py").write_text(
        f"from alembic import op\n\nrevision = 'teste'\ndown_revision = '{revision}'\n\n\n"
        f"def upgrade() -> None:\n    op.execute({change!r})\n",
        "utf-8",
    )
    author = ("-c", "user.name=teste", "-c", "user.email=teste@example.com")
    git("add", "--all", folder=origin)
    git(*author, "-c", "commit.gpgsign=false", "commit", "--message", "teste", folder=origin)


def check_update(site: Installation, folder: Path, file: str) -> None:
    origin, server = folder / "origem", folder / "servidor"
    git("clone", str(ROOT), str(origin))
    git("checkout", "-B", "main", folder=origin)
    git("clone", str(origin), str(server))
    shutil.copy(site.settings, server / ".env.prod")
    update = [sys.executable, "scripts/update.py"]
    current, revision = version(server), site.sql(REVISION)

    release(origin, revision, "SELECT defeito")
    failed = run(update, server)
    refused = "atual continua no ar" in failed.stderr
    check("uma mudança com defeito no banco é recusada", refused, failed)
    check("o sistema não parou", site.exercises() == ["Lista 1", "Lista 2"])
    check("o código voltou à versão no ar", version(server) == current)

    release(origin, revision, "DELETE FROM exercises")
    updated = run(update, server)
    check("a versão seguinte entra no ar", updated.returncode == 0, updated)
    check("ela apaga o que não devia", site.exercises() == [])
    site.publish("Lista 3", site.sign_in())

    for line in updated.stdout.splitlines():
        if line.startswith("  "):
            program, *arguments = line.split()
            run([sys.executable if "python" in program else program, *arguments], server)
    check("os comandos mostrados voltam à anterior", version(server) == current)
    check("os dados são os da cópia", site.exercises() == ["Lista 1", "Lista 2"])
    files = site.run(*IN_STORAGE, "find . -type f").split()
    check("nenhum arquivo sobra nem falta", len(files) == 2)
    check("o PDF continua igual", site.get(file, site.sign_in()).body == SHEET.read_bytes())


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument(
        "--local-ocr", action="store_true", help="testa só a instalação com o leitor local"
    )
    options = parser.parse_args()

    # Vale também para os scripts chamados daqui.
    os.environ["COMPOSE_PROJECT_NAME"] = PROJECT
    with tempfile.TemporaryDirectory(prefix="verhulst-teste-") as name:
        folder = Path(name)
        site = Installation(folder, local_ocr=options.local_ocr)
        try:
            # O que uma execução interrompida deixou atrapalharia esta.
            site.remove()
            site.run("build", quiet=False)
            print("Instalação do zero", flush=True)
            site.run("up", "--detach", "--wait")
            check_database(site)
            check_page(site)
            token, file = check_api(site)
            if options.local_ocr:
                check_local_reader(site, token)
            else:
                print("Cópia de segurança", flush=True)
                copy = check_backup(site, folder / "copias")
                print("Restauração em outra máquina", flush=True)
                site.remove()
                site = Installation(folder)
                check_restore(site, copy, file)
                print("Atualização", flush=True)
                check_update(site, folder, file)
        except Failure as failure:
            print(f"\nPRODUÇÃO: FALHOU. {failure}\n", file=sys.stderr)
            print(site.run("logs", "--tail", "60"), file=sys.stderr)
            return 1
        finally:
            site.remove()
            run(["docker", "image", "rm", f"{PROJECT}-api", f"{PROJECT}-web"], ROOT)
    print("\nPRODUÇÃO: tudo certo")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
