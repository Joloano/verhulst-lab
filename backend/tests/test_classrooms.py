"""Renomear, trocar o código, arquivar e excluir uma turma."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI

from tests.conftest import Account, ClassroomFixture
from tests.test_classroom_flow import LATEX, png
from tests.test_removal import send, stored
from tests.test_rounds import plan


async def archive(classroom: ClassroomFixture, archived: bool = True) -> Any:
    url = f"/classrooms/{classroom.id}"
    response = await classroom.professor.patch(url, json={"archived": archived})
    assert response.status_code == 200, response.text
    return response.json()


async def test_professor_renames_and_changes_the_code(classroom: ClassroomFixture) -> None:
    url = f"/classrooms/{classroom.id}"
    change = {"title": "EDO I, 2027", "description": "Noturno"}
    for stranger in (classroom.student, classroom.outsider):
        assert (await stranger.patch(url, json=change)).status_code == 403
        assert (await stranger.delete(url)).status_code == 403
    renamed = (await classroom.professor.patch(url, json=change)).json()
    assert (renamed["title"], renamed["description"]) == ("EDO I, 2027", "Noturno")
    # O que não vai no pedido fica como está.
    kept = (await classroom.professor.patch(url, json={"description": ""})).json()
    assert (kept["title"], kept["description"]) == ("EDO I, 2027", "")
    assert (await classroom.professor.patch(url, json={"title": " "})).status_code == 422


async def test_an_archived_classroom_is_read_only(classroom: ClassroomFixture) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    room = f"/classrooms/{classroom.id}"
    sent = await send(classroom, ana)
    exercise = (await helena.post(f"{room}/exercises", data={"title": "Lista"})).json()["id"]
    novice = {"name": "Davi", "registration": "20260077"}
    davi = (await helena.post(f"{room}/students", json=novice)).json()["student"]["id"]
    round_id = (await helena.post(f"{room}/rounds", json=plan())).json()["id"]
    assert (await archive(classroom))["archived_at"] is not None

    solution = {"kind": "INTERACTIVE", "title": "S", "equation_latex": LATEX}
    graph = {"data": {"title": "G", "confirmed_latex": LATEX}}
    answer = {"answer": 1, "correct": True, "finished": True, "hints_used": 0}
    changes: list[tuple[Account, str, str, dict[str, Any]]] = [
        (ana, "POST", f"{room}/submissions", {"data": solution}),
        (ana, "PUT", f"/submissions/{sent['id']}", {"data": solution}),
        (bruno, "POST", f"/submissions/{sent['id']}/comments", {"json": {"body": "Oi"}}),
        (ana, "POST", f"{room}/conversations/{ana.id}", {"json": {"body": "Oi"}}),
        (ana, "PUT", f"{room}/lessons/logistica/1/taxa", {"json": answer}),
        (ana, "PUT", f"{room}/drafts/livre", {"json": {"content": "{}", "base": None}}),
        (ana, "POST", f"{room}/graphs", {**graph, "files": {"snapshot": ("s.png", png())}}),
        (helena, "POST", f"{room}/exercises", {"data": {"title": "X"}}),
        (helena, "PATCH", f"/exercises/{exercise}", {"json": {"title": "X"}}),
        (helena, "POST", f"{room}/rounds", {"json": plan()}),
        (helena, "PUT", f"/rounds/{round_id}", {"json": plan()}),
        (helena, "PUT", f"{room}/lessons/release", {"json": {"path": "logistica", "released": 2}}),
        (helena, "POST", f"{room}/invite-code", {}),
        (helena, "POST", f"{room}/students", {"json": {"name": "E", "registration": "20260078"}}),
    ]
    for who, method, path, body in changes:
        refused = await who.http.request(method, f"/api/v1{path}", **body)
        assert (refused.status_code, path) == (409, path), refused.text
        assert "arquivada" in refused.json()["detail"]

    # Ler, inclusive as dúvidas, e tirar um documento enviado por engano continuam possíveis.
    for path in ("feed", "rounds", "graphs", "lessons", f"conversations/{ana.id}"):
        assert (await ana.get(f"{room}/{path}")).status_code == 200
    assert (await ana.post(f"{room}/conversations/{ana.id}/read")).status_code == 204
    assert (await ana.delete(f"/submissions/{sent['id']}")).status_code == 204
    # Quem esquece a senha ainda consegue uma nova para consultar a turma.
    assert (await helena.post(f"{room}/students/{davi}/reset-password")).status_code == 200
    renamed = await helena.patch(f"{room}/students/{davi}", json={"name": "Davi Reis"})
    assert renamed.json()["name"] == "Davi Reis"
    code = {"invite_code": classroom.invite_code}
    late = await classroom.outsider.post("/classrooms/join", json=code)
    assert (late.status_code, "arquivada" in late.json()["detail"]) == (409, True)

    assert (await archive(classroom, False))["archived_at"] is None
    assert (await ana.post(f"{room}/submissions", data=solution)).status_code == 201


def test_every_change_goes_through_the_archive_check(app: FastAPI) -> None:
    """Uma rota nova que altera algo de uma turma precisa entrar no teste acima."""
    known = {
        "POST /classrooms",
        "POST /classrooms/join",
        "PATCH /classrooms/{classroom_id}",
        "POST /classrooms/{classroom_id}/invite-code",
        "POST /classrooms/{classroom_id}/exercises",
        "PATCH /exercises/{exercise_id}",
        "POST /classrooms/{classroom_id}/submissions",
        "PUT /submissions/{submission_id}",
        "POST /submissions/{submission_id}/comments",
        "POST /classrooms/{classroom_id}/rounds",
        "PUT /rounds/{round_id}",
        "POST /classrooms/{classroom_id}/graphs",
        "POST /classrooms/{classroom_id}/conversations/{student_id}",
        "POST /classrooms/{classroom_id}/conversations/{student_id}/read",
        "PUT /classrooms/{classroom_id}/lessons/release",
        "PUT /classrooms/{classroom_id}/lessons/{path}/{lesson}/{step}",
        "PUT /classrooms/{classroom_id}/lessons/{path}/{lesson}/{step}/feedback/{student_id}",
        "PUT /classrooms/{classroom_id}/drafts/{slot}",
        "POST /classrooms/{classroom_id}/students",
        "PATCH /classrooms/{classroom_id}/students/{student_id}",
        "POST /classrooms/{classroom_id}/students/{student_id}/reset-password",
        # O caderno é de quem o escreve: continua mudando fora da turma.
        "POST /notebooks",
        "PUT /notebooks/{notebook_id}",
        "PUT /notebooks/{notebook_id}/feedback",
        "POST /notebooks/{notebook_id}/feedback/read",
        # Não são de uma turma.
        "POST /math/parse",
        "POST /math/step",
        "POST /ocr/equation",
    }
    found = {
        f"{method.upper()} {path.removeprefix('/api/v1')}"
        for path, methods in app.openapi()["paths"].items()
        if "/auth/" not in path
        for method in methods.keys() & {"post", "put", "patch"}
    }
    assert found == known


async def test_deleting_a_classroom_closes_the_accounts_made_for_it(
    classroom: ClassroomFixture,
) -> None:
    """Só as que o professor criou e que ficam sem nada; as dos próprios alunos continuam."""
    helena, room = classroom.professor, f"/classrooms/{classroom.id}"
    other = (await helena.post("/classrooms", json={"title": "EDO II"})).json()
    accounts = []
    for number in ("20260077", "20260078"):
        created = await helena.post(f"{room}/students", json={"name": "D", "registration": number})
        accounts.append({"login": number, "password": created.json()["temporary_password"]})
    login = await helena.http.post("/api/v1/auth/login", json=accounts[1])
    token = {"Authorization": f"Bearer {login.json()['access_token']}"}
    password = {"current_password": accounts[1]["password"], "new_password": "outra-senha-longa"}
    changed = await helena.http.post("/api/v1/auth/me/password", json=password, headers=token)
    accounts[1]["password"] = password["new_password"]
    token = {"Authorization": f"Bearer {changed.json()['access_token']}"}
    code = {"invite_code": other["invite_code"]}
    joined = await helena.http.post("/api/v1/classrooms/join", json=code, headers=token)
    assert joined.status_code == 200, joined.text

    assert (await helena.delete(room)).status_code == 204
    entered = [
        (await helena.http.post("/api/v1/auth/login", json=account)).status_code
        for account in accounts
    ]
    assert entered == [401, 200]
    assert (await classroom.student.get("/classrooms")).json() == []


async def test_deleting_a_classroom_erases_it_but_keeps_the_notebooks(
    classroom: ClassroomFixture, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    ana, helena = classroom.student, classroom.professor
    room = f"/classrooms/{classroom.id}"
    await send(classroom, ana)
    saved = [
        await ana.post(
            f"{room}/graphs",
            data={"title": title, "confirmed_latex": LATEX},
            files={"snapshot": ("s.png", png(), "image/png")},
        )
        for title in ("Figura", "Solto")
    ]
    figure = saved[0].json()["id"]
    draft = {"title": "Artigo", "classroom_id": classroom.id}
    notebook = (await ana.post("/notebooks", json=draft)).json()
    content = {"sections": {}, "references": [], "figures": [{"graph_id": figure, "caption": ""}]}
    body = {"title": "Artigo", "content": content, "shared": True, "base": notebook["updated_at"]}
    assert (await ana.http.put(f"/api/v1/notebooks/{notebook['id']}", json=body)).status_code == 200
    assert len(stored(tmp_path)) == 3

    await archive(classroom)
    with caplog.at_level("INFO", logger="verhulst.audit"):
        assert (await helena.delete(room)).status_code == 204
    assert json.loads(caplog.records[-1].message)["event"] == "classroom.deleted"
    assert (await ana.get(room)).status_code == 404
    assert (await ana.get("/classrooms")).json() == []
    kept = (await ana.get(f"/notebooks/{notebook['id']}")).json()
    assert (kept["classroom"], len(kept["content"]["figures"])) == (None, 1)
    image = await ana.get(f"/notebooks/{notebook['id']}/figures/{figure}")
    assert image.status_code == 200
    # Só a imagem que o caderno usa fica no servidor.
    assert len(stored(tmp_path)) == 1
