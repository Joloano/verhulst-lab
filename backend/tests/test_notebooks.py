import asyncio
import json
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command
from app.db.models import NotebookImage
from tests.conftest import Account, ClassroomFixture, alembic_config
from tests.test_accounts import PASSWORD
from tests.test_classroom_flow import LATEX, png


async def start(classroom: ClassroomFixture, who: Account) -> dict[str, Any]:
    payload = {"title": "Decaimento e datação", "classroom_id": classroom.id}
    response = await who.post("/notebooks", json=payload)
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def save(who: Account, notebook: dict[str, Any], **changes: Any) -> httpx.Response:
    payload = {
        "title": notebook["title"],
        "content": notebook["content"],
        "shared": notebook["shared"],
        "base": notebook["updated_at"],
        **changes,
    }
    response: httpx.Response = await who.http.put(
        f"/api/v1/notebooks/{notebook['id']}", json=payload
    )
    return response


async def draw(classroom: ClassroomFixture, who: Account, title: str = "Meia-vida") -> str:
    response = await who.post(
        f"/classrooms/{classroom.id}/graphs",
        data={"title": title, "confirmed_latex": LATEX},
        files={"snapshot": ("s.png", png(), "image/png")},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def with_figures(*graphs: str) -> dict[str, Any]:
    return {"figures": [{"graph_id": graph, "caption": "O decaimento"} for graph in graphs]}


def stored(root: Path) -> int:
    return sum(path.is_file() for path in root.rglob("*"))


async def test_notebook_is_private_until_shared(classroom: ClassroomFixture) -> None:
    ana, helena = classroom.student, classroom.professor
    index = f"/classrooms/{classroom.id}/notebooks"
    notebook = await start(classroom, ana)
    assert (notebook["content"]["authors"], notebook["content"]["advisors"]) == ([], [])
    path = f"/notebooks/{notebook['id']}"
    ana_lima = {"name": "Ana Lima", "institution": "Escola A", "email": "ana@example.com"}
    content = {
        # Em branco, uma linha que o autor acabou de acrescentar.
        "authors": [ana_lima, {"name": "", "institution": "Escola A", "email": ""}],
        "advisors": [{"name": "Helena", "institution": "", "email": ""}],
        "sections": {"introduction": "Segundo Zill (2016), $N'=-kN$."},
        "references": ["ZILL, D. G. **Equações diferenciais**. 2016."],
        "figures": [],
    }
    saved = await save(ana, notebook, content=content)
    assert saved.status_code == 200
    assert saved.json()["content"] == content
    for person in (helena, classroom.other_student, classroom.outsider):
        assert (await person.get(path)).status_code == 403
    assert (await helena.get(index)).json() == []

    shared = await save(ana, saved.json(), shared=True)
    assert [n["title"] for n in (await helena.get(index)).json()] == ["Decaimento e datação"]
    assert (await ana.get(index)).status_code == 403
    assert (await classroom.other_student.get(path)).status_code == 403
    assert (await save(helena, shared.json(), title="Outro")).status_code == 403
    feedback = {"feedback": "Explique a meia-vida antes."}
    given = await helena.http.put(f"/api/v1{path}/feedback", json=feedback)
    assert given.status_code == 200
    refused = await ana.http.put(f"/api/v1{path}/feedback", json=feedback)
    assert refused.status_code == 403
    assert (await ana.get(path)).json()["feedback"] == feedback["feedback"]


async def test_feedback_is_new_until_the_author_opens_it(classroom: ClassroomFixture) -> None:
    ana, helena = classroom.student, classroom.professor
    notebook = (await save(ana, await start(classroom, ana), shared=True)).json()
    path = f"/notebooks/{notebook['id']}"

    async def signs(who: Account, index: str) -> tuple[bool, bool, bool]:
        [item] = (await who.get(index)).json()
        return (
            item["feedback_at"] is not None,
            item["feedback_unread"],
            item["changed_since_feedback"],
        )

    async def give(text: str) -> None:
        response = await helena.http.put(f"/api/v1{path}/feedback", json={"feedback": text})
        assert response.status_code == 200

    shared = f"/classrooms/{classroom.id}/notebooks"
    assert await signs(ana, "/notebooks") == (False, False, False)
    await give("Explique a meia-vida antes.")
    assert await signs(ana, "/notebooks") == (True, True, False)
    # O professor não a marca como lida no lugar do autor.
    assert (await helena.post(f"{path}/feedback/read")).status_code == 403
    assert (await ana.post(f"{path}/feedback/read")).status_code == 204
    assert await signs(ana, "/notebooks") == (True, False, False)

    changed = await save(ana, notebook, title="Datação, segunda versão")
    assert changed.status_code == 200
    assert await signs(helena, shared) == (True, False, True)
    # Enviar o mesmo texto de novo não é outra devolutiva.
    await give("Explique a meia-vida antes.")
    assert await signs(helena, shared) == (True, False, True)
    await give("Agora sim.")
    assert await signs(ana, "/notebooks") == (True, True, False)
    await give("")
    assert await signs(ana, "/notebooks") == (False, False, False)


async def test_an_older_tab_does_not_overwrite_newer_text(classroom: ClassroomFixture) -> None:
    old = await start(classroom, classroom.student)
    assert (await save(classroom.student, old, title="Novo")).status_code == 200
    late = await save(classroom.student, old, title="Velho")
    assert late.status_code == 409
    current = await classroom.student.get(f"/notebooks/{old['id']}")
    assert current.json()["title"] == "Novo"


async def test_content_is_validated_and_author_can_delete(classroom: ClassroomFixture) -> None:
    notebook = await start(classroom, classroom.student)
    for content in (
        {"sections": {"inventada": "x"}},
        {"references": [""]},
        {"figures": [{"graph_id": "x"}]},
        {"authors": [{"name": "a"}] * 13},
        {"advisors": [{"name": "a"}] * 4},
        {"authors": [{"name": "a" * 121}]},
    ):
        assert (await save(classroom.student, notebook, content=content)).status_code == 422
    path = f"/notebooks/{notebook['id']}"
    assert (await classroom.other_student.delete(path)).status_code == 403
    assert (await classroom.student.delete(path)).status_code == 204
    assert (await classroom.student.get(path)).status_code == 404


async def test_a_notebook_only_starts_in_a_classroom_of_its_author(
    classroom: ClassroomFixture,
) -> None:
    payload = {"title": "X", "classroom_id": classroom.id}
    assert (await classroom.outsider.post("/notebooks", json=payload)).status_code == 403
    alone = await classroom.outsider.post("/notebooks", json={"title": "Fora de turma"})
    assert (alone.status_code, alone.json()["classroom"]) == (201, None)
    listed = (await classroom.outsider.get("/notebooks")).json()
    assert [notebook["title"] for notebook in listed] == ["Fora de turma"]


async def test_author_keeps_the_notebook_after_leaving_the_classroom(
    classroom: ClassroomFixture,
) -> None:
    ana, helena = classroom.student, classroom.professor
    graph = await draw(classroom, ana)
    notebook = await start(classroom, ana)
    notebook = (await save(ana, notebook, content=with_figures(graph), shared=True)).json()
    study = {"kind": "INTERACTIVE", "title": "Minha", "equation_latex": LATEX}
    await ana.post(f"/classrooms/{classroom.id}/submissions", data=study)
    left = await helena.delete(f"/classrooms/{classroom.id}/students/{ana.id}")
    assert left.json() == {"account_deleted": False}

    path = f"/notebooks/{notebook['id']}"
    assert [n["id"] for n in (await ana.get("/notebooks")).json()] == [notebook["id"]]
    assert (await ana.get(path)).json()["figure_titles"] == {graph: "Meia-vida"}
    assert (await ana.get(f"{path}/figures/{graph}")).content == png()
    saved = await save(ana, notebook, title="Terminado depois")
    assert saved.status_code == 200, saved.text
    # O que ela resolveu e salvou continua à mão para o texto.
    assert [s["title"] for s in (await ana.get("/submissions/mine")).json()] == ["Minha"]
    assert [g["id"] for g in (await ana.get("/graphs/mine")).json()] == [graph]
    # O professor segue lendo o que foi compartilhado, até o autor mudar de ideia.
    assert (await helena.get(f"{path}/figures/{graph}")).status_code == 200
    assert (await classroom.other_student.get(f"{path}/figures/{graph}")).status_code == 403
    await save(ana, saved.json(), shared=False)
    assert (await helena.get(path)).status_code == 403
    assert (await ana.delete(path)).status_code == 204


async def test_notebook_and_figures_survive_the_end_of_the_classroom(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    ana, helena = classroom.student, classroom.professor
    used, unused = await draw(classroom, ana), await draw(classroom, ana, "Rascunho")
    notebook = await start(classroom, ana)
    notebook = (await save(ana, notebook, content=with_figures(used))).json()
    await start(classroom, helena)
    for account in (ana, classroom.other_student):
        await helena.delete(f"/classrooms/{classroom.id}/students/{account.id}")
    closed = await helena.post("/auth/me/delete", json={"current_password": PASSWORD})
    assert closed.status_code == 204

    path = f"/notebooks/{notebook['id']}"
    current = (await ana.get(path)).json()
    assert current["classroom"] is None
    assert current["content"] == notebook["content"]
    assert current["figure_titles"] == {used: "Meia-vida"}
    assert (await ana.get(f"{path}/figures/{used}")).content == png()
    assert (await ana.get(f"/graphs/{unused}")).status_code == 404
    # Só o arquivo da figura ficou; ele some com o caderno.
    assert stored(tmp_path) == 1
    # Salvar como outro caderno leva a figura junto, mesmo sem o gráfico original.
    copy = (await ana.post("/notebooks", json={"title": "Cópia"})).json()
    copy = (await save(ana, copy, content=current["content"])).json()
    assert copy["figure_titles"] == {used: "Meia-vida"}
    assert (await ana.delete(path)).status_code == 204
    assert (await ana.get(f"/notebooks/{copy['id']}/figures/{used}")).content == png()
    assert (await ana.delete(f"/notebooks/{copy['id']}")).status_code == 204
    assert stored(tmp_path) == 0


async def test_deleting_a_graph_does_not_break_the_notebook_that_uses_it(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    ana = classroom.student
    graph, theirs = await draw(classroom, ana), await draw(classroom, classroom.other_student)
    notebook = await start(classroom, ana)
    # Gráfico alheio ou inexistente não vira figura, e o texto é salvo mesmo assim.
    content = {**with_figures(graph, theirs, str(uuid4())), "sections": {"results": "Texto."}}
    saved = (await save(ana, notebook, content=content)).json()
    assert [figure["graph_id"] for figure in saved["content"]["figures"]] == [graph]
    assert saved["content"]["sections"] == {"results": "Texto."}
    path = f"/notebooks/{notebook['id']}/figures"
    assert (await ana.get(f"{path}/{theirs}")).status_code == 404

    assert (await ana.delete(f"/graphs/{graph}")).status_code == 204
    assert (await ana.get(f"{path}/{graph}")).content == png()
    saved = (await save(ana, saved, title="Outro título")).json()
    assert saved["figure_titles"] == {graph: "Meia-vida"}
    # Tirar a figura libera o arquivo que ninguém mais usa; resta o do colega.
    saved = (await save(ana, saved, content=with_figures())).json()
    assert saved["figure_titles"] == {}
    assert stored(tmp_path) == 1


async def test_closing_the_account_deletes_the_notebooks_and_their_files(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    ana = classroom.student
    graph = await draw(classroom, ana)
    await save(ana, await start(classroom, ana), content=with_figures(graph))
    await ana.delete(f"/graphs/{graph}")
    assert stored(tmp_path) == 1
    closed = await ana.post("/auth/me/delete", json={"current_password": PASSWORD})
    assert closed.status_code == 204
    assert stored(tmp_path) == 0


def test_migration_keeps_the_figures_already_chosen(database_url: str) -> None:
    """Cadernos anteriores guardavam só o id do gráfico no texto."""
    ids = {name: uuid4() for name in ("user", "classroom", "graph", "notebook")}
    figure = json.dumps({"figures": [{"graph_id": str(ids["graph"]), "caption": ""}]})
    before = [
        """INSERT INTO users (id, name, password_hash, role)
           VALUES (:user, 'Ana', '', 'STUDENT')""",
        """INSERT INTO classrooms (id, title, description, invite_code, professor_id)
           VALUES (:classroom, 'EDO', '', 'EDO-TEST', :user)""",
        """INSERT INTO saved_graphs (id, classroom_id, author_id, confirmed_latex, equation_type,
             rhs_expression, params_json, view_config_json, snapshot_storage_key, title)
           VALUES (:graph, :classroom, :user, 'x', 'ODE_1ST', 'x', '{}', '{}', 'arquivo.png',
             'Meia-vida')""",
        """INSERT INTO notebooks (id, classroom_id, author_id, title, content)
           VALUES (:notebook, :classroom, :user, 'T', CAST(:figure AS jsonb))""",
    ]

    async def run(*statements: str) -> None:
        engine = create_async_engine(database_url)
        async with engine.begin() as connection:
            for statement in statements:
                used = {name: value for name, value in values.items() if f":{name}" in statement}
                await connection.execute(text(statement), used)
        await engine.dispose()

    async def images() -> list[tuple[Any, ...]]:
        engine = create_async_engine(database_url)
        async with engine.connect() as connection:
            rows = (await connection.execute(select(NotebookImage.__table__))).all()
        await engine.dispose()
        return [tuple(row) for row in rows]

    values: dict[str, Any] = {**ids, "figure": figure}
    command.downgrade(alembic_config(), "0011")
    try:
        asyncio.run(run(*before))
    finally:
        command.upgrade(alembic_config(), "head")
    expected = (ids["notebook"], ids["graph"], "Meia-vida", "arquivo.png")
    assert asyncio.run(images()) == [expected]
    asyncio.run(run("TRUNCATE users CASCADE"))
