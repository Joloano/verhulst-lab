from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from tests.conftest import Account, ClassroomFixture, Register
from tests.test_classroom_flow import LATEX, png

PASSWORD = "senha-segura"
NEW = {"name": "Davi Souza", "registration": "2026 abc-1", "email": ""}


async def sign_in(app: FastAPI, login: str, password: str = PASSWORD) -> httpx.Response:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        payload = {"login": login, "password": password}
        return await http.post("/api/v1/auth/login", json=payload)


def session(app: FastAPI, tokens: dict[str, str], user_id: str = "") -> Account:
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    http = AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers)
    return Account(http, user_id)


async def add_student(classroom: ClassroomFixture, **changes: Any) -> dict[str, Any]:
    path = f"/classrooms/{classroom.id}/students"
    response = await classroom.professor.post(path, json={**NEW, **changes})
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


# ----------------------------------------------------------------------- cadastro e login


@pytest.mark.parametrize(
    ("role", "registration", "status"),
    [
        ("PROFESSOR", "7654321", 201),
        ("PROFESSOR", " 765 4321 ", 201),
        ("PROFESSOR", "765432", 422),
        ("PROFESSOR", "ABC4321", 422),
        ("STUDENT", "2026.1-ab", 201),
        ("STUDENT", "ab", 422),
        ("STUDENT", "a@b.c", 422),
    ],
)
async def test_registration_format(
    client: AsyncClient, role: str, registration: str, status: int
) -> None:
    payload = {
        "name": "X",
        "email": "x@example.com",
        "password": PASSWORD,
        "role": role,
        "registration": registration,
    }
    response = await client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == status, response.text


async def test_login_accepts_siape_student_number_or_email(
    app: FastAPI, client: AsyncClient
) -> None:
    for role, number, email in (
        ("PROFESSOR", "7654321", "h@example.com"),
        ("STUDENT", "2026ab", None),
    ):
        payload = {
            "name": "X",
            "email": email,
            "password": PASSWORD,
            "role": role,
            "registration": number,
        }
        assert (await client.post("/api/v1/auth/register", json=payload)).status_code == 201
    for login in ("7654321", " 7654321", "H@example.com", "2026ab", "2026AB"):
        assert (await sign_in(app, login)).status_code == 200, login
    assert (await sign_in(app, "0000000")).status_code == 401


async def test_professor_needs_email_and_numbers_are_unique(
    client: AsyncClient, register: Register
) -> None:
    await register("helena", "PROFESSOR")  # SIAPE 1000001
    base = {"name": "X", "password": PASSWORD, "role": "PROFESSOR"}
    missing = await client.post(
        "/api/v1/auth/register", json={**base, "registration": "7654321", "email": " "}
    )
    assert missing.json()["detail"] == "Informe o e-mail."
    repeated = await client.post(
        "/api/v1/auth/register",
        json={**base, "registration": "1000001", "email": "outro@example.com"},
    )
    assert repeated.status_code == 409
    assert "SIAPE" in repeated.json()["detail"]


# --------------------------------------------------------------- professor gerencia alunos


async def test_professor_manages_a_student_from_creation_to_removal(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    path = f"/classrooms/{classroom.id}/students"
    created = await add_student(classroom)
    student, password = created["student"], created["temporary_password"]
    assert student["registration"] == "2026ABC-1"
    assert student["email"] is None
    assert student["managed"] and student["must_change_password"]

    listed = (await classroom.professor.get(path)).json()
    assert [s["name"] for s in listed] == ["ana", "bruno", "Davi Souza"]
    assert "password_hash" not in listed[0]
    found = (await classroom.professor.get(path, params={"q": "abc-"})).json()
    assert [s["name"] for s in found] == ["Davi Souza"]
    assert (await classroom.professor.get(path, params={"q": "%"})).json() == []

    url = f"{path}/{student['id']}"
    edited = await classroom.professor.patch(url, json={"name": "Davi S.", "registration": "99887"})
    assert (edited.json()["name"], edited.json()["registration"]) == ("Davi S.", "99887")
    conflict = await classroom.professor.patch(url, json={"registration": "1000002"})
    assert conflict.status_code == 409
    assert (await sign_in(app, "99887", password)).status_code == 200

    assert (await classroom.professor.delete(url)).json() == {"account_deleted": True}
    assert (await sign_in(app, "99887", password)).status_code == 401


async def test_temporary_password_only_allows_choosing_a_new_one(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    created = await add_student(classroom)
    temporary = created["temporary_password"]
    student = session(app, (await sign_in(app, "2026abc-1", temporary)).json())
    assert (await student.get("/auth/me")).json()["must_change_password"] is True
    assert (await student.get(f"/classrooms/{classroom.id}/feed")).status_code == 403

    same = {"current_password": temporary, "new_password": temporary}
    assert (await student.post("/auth/me/password", json=same)).status_code == 422
    change = {"current_password": temporary, "new_password": "outra-senha-boa"}
    tokens = await student.post("/auth/me/password", json=change)
    assert tokens.status_code == 200
    assert (await student.get("/auth/me")).status_code == 401  # a sessão antiga caiu
    renewed = session(app, tokens.json())
    assert (await renewed.get(f"/classrooms/{classroom.id}/feed")).status_code == 200


async def test_reset_password_ends_the_student_sessions(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    created = await add_student(classroom)
    old = (await sign_in(app, "2026abc-1", created["temporary_password"])).json()
    url = f"/classrooms/{classroom.id}/students/{created['student']['id']}/reset-password"
    new = (await classroom.professor.post(url)).json()["temporary_password"]
    assert new != created["temporary_password"]
    assert (await session(app, old).get("/auth/me")).status_code == 401
    assert (await sign_in(app, "2026abc-1", created["temporary_password"])).status_code == 401
    assert (await sign_in(app, "2026abc-1", new)).status_code == 200


async def test_professor_cannot_take_over_an_account_they_did_not_create(
    app: FastAPI, classroom: ClassroomFixture, register: Register
) -> None:
    path = f"/classrooms/{classroom.id}/students"
    url = f"{path}/{classroom.student.id}"
    assert (await classroom.professor.patch(url, json={"name": "X"})).status_code == 403
    assert (await classroom.professor.post(f"{url}/reset-password")).status_code == 403
    # Cadastrar uma matrícula existente não inclui nem revela a conta.
    taken = await classroom.professor.post(path, json={**NEW, "registration": "1000002"})
    assert taken.status_code == 409
    assert "ana" not in taken.text

    # Outro professor, mesmo dentro da turma, não alcança os alunos dela.
    created = await add_student(classroom)
    intruder = await register("ivo", "PROFESSOR")
    await intruder.post("/classrooms/join", json={"invite_code": classroom.invite_code})
    target = f"{path}/{created['student']['id']}"
    for account in (intruder, classroom.student, classroom.outsider):
        assert (await account.get(path)).status_code == 403
        assert (await account.post(path, json=NEW)).status_code == 403
        assert (await account.patch(target, json={"name": "X"})).status_code == 403
        assert (await account.post(f"{target}/reset-password")).status_code == 403
        assert (await account.delete(target)).status_code == 403


async def test_removing_keeps_accounts_that_are_in_use(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    path = f"/classrooms/{classroom.id}/students"
    # Quem se cadastrou sozinho sai da turma, mas mantém a conta.
    removed = await classroom.professor.delete(f"{path}/{classroom.student.id}")
    assert removed.json() == {"account_deleted": False}
    assert (await classroom.student.get(f"/classrooms/{classroom.id}/feed")).status_code == 403
    assert (await classroom.student.get("/auth/me")).status_code == 200

    # Quem publicou também: a solução continua no mural, com o nome.
    created = await add_student(classroom)
    temporary = created["temporary_password"]
    first = session(app, (await sign_in(app, "2026abc-1", temporary)).json())
    change = {"current_password": temporary, "new_password": "outra-senha-boa"}
    student = session(app, (await first.post("/auth/me/password", json=change)).json())
    data = {"kind": "INTERACTIVE", "title": "S", "equation_latex": LATEX}
    sent = await student.post(f"/classrooms/{classroom.id}/submissions", data=data)
    assert sent.status_code == 201
    kept = await classroom.professor.delete(f"{path}/{created['student']['id']}")
    assert kept.json() == {"account_deleted": False}
    feed = (await classroom.professor.get(f"/classrooms/{classroom.id}/feed")).json()
    assert feed["items"][0]["author"]["name"] == "Davi Souza"

    # O dono da turma não aparece na lista nem pode ser removido por ela.
    owner = await classroom.professor.delete(f"{path}/{classroom.professor.id}")
    assert owner.status_code == 404


# ------------------------------------------------------------------------- própria conta


async def test_professor_edits_own_account(app: FastAPI, classroom: ClassroomFixture) -> None:
    change = {"name": "Helena D.", "registration": "7654321", "email": "novo@example.com"}
    wrong = await classroom.professor.patch("/auth/me", json={**change, "current_password": "x"})
    assert wrong.status_code == 422
    ok = await classroom.professor.patch("/auth/me", json={**change, "current_password": PASSWORD})
    assert ok.json()["registration"] == "7654321"
    assert (await sign_in(app, "7654321")).status_code == 200
    assert (await sign_in(app, "1000001")).status_code == 401


async def test_managed_student_keeps_name_and_number(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    created = await add_student(classroom)
    temporary = created["temporary_password"]
    student = session(app, (await sign_in(app, "2026abc-1", temporary)).json())
    base = {"name": "Davi Souza", "registration": "2026ABC-1", "current_password": temporary}
    renamed = await student.patch("/auth/me", json={**base, "name": "Outro"})
    assert renamed.status_code == 403
    email = await student.patch("/auth/me", json={**base, "email": "davi@example.com"})
    assert email.json()["email"] == "davi@example.com"


async def test_professor_closes_account_only_without_students(
    app: FastAPI, classroom: ClassroomFixture, tmp_path: Path
) -> None:
    await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "X"},
        files={"file": ("a.png", png(), "image/png")},
    )
    proof = {"current_password": PASSWORD}
    blocked = await classroom.professor.post("/auth/me/delete", json=proof)
    assert blocked.status_code == 409
    for account in (classroom.student, classroom.other_student):
        path = f"/classrooms/{classroom.id}/students/{account.id}"
        assert (await classroom.professor.delete(path)).status_code == 200
    wrong = await classroom.professor.post("/auth/me/delete", json={"current_password": "x"})
    assert wrong.status_code == 422
    assert (await classroom.professor.post("/auth/me/delete", json=proof)).status_code == 204
    assert (await classroom.professor.get("/auth/me")).status_code == 401
    assert (await sign_in(app, "1000001")).status_code == 401
    assert (await classroom.student.get(f"/classrooms/{classroom.id}")).status_code == 404
    assert not [p for p in tmp_path.rglob("*") if p.is_file()]


async def test_closed_student_account_becomes_anonymous(classroom: ClassroomFixture) -> None:
    data = {"kind": "INTERACTIVE", "title": "S", "equation_latex": LATEX}
    await classroom.student.post(f"/classrooms/{classroom.id}/submissions", data=data)
    proof = {"current_password": PASSWORD}
    assert (await classroom.student.post("/auth/me/delete", json=proof)).status_code == 204
    feed = (await classroom.professor.get(f"/classrooms/{classroom.id}/feed")).json()
    assert feed["items"][0]["author"]["name"] == "Conta excluída"
