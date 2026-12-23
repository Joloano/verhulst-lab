from typing import Any

import httpx

from tests.conftest import Account, ClassroomFixture


async def start(classroom: ClassroomFixture, who: Account) -> dict[str, Any]:
    path = f"/classrooms/{classroom.id}/notebooks"
    response = await who.post(path, json={"title": "Decaimento e datação"})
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


async def test_notebook_is_private_until_shared(classroom: ClassroomFixture) -> None:
    ana, helena = classroom.student, classroom.professor
    index = f"/classrooms/{classroom.id}/notebooks"
    notebook = await start(classroom, ana)
    path = f"/notebooks/{notebook['id']}"
    content = {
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
    assert (await classroom.other_student.get(path)).status_code == 403
    assert (await save(helena, shared.json(), title="Outro")).status_code == 403
    feedback = {"feedback": "Explique a meia-vida antes."}
    given = await helena.http.put(f"/api/v1{path}/feedback", json=feedback)
    assert given.status_code == 200
    refused = await ana.http.put(f"/api/v1{path}/feedback", json=feedback)
    assert refused.status_code == 403
    assert (await ana.get(path)).json()["feedback"] == feedback["feedback"]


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
    ):
        assert (await save(classroom.student, notebook, content=content)).status_code == 422
    path = f"/notebooks/{notebook['id']}"
    assert (await classroom.other_student.delete(path)).status_code == 403
    assert (await classroom.student.delete(path)).status_code == 204
    assert (await classroom.student.get(path)).status_code == 404


async def test_lists_only_my_own_submissions(classroom: ClassroomFixture) -> None:
    path = f"/classrooms/{classroom.id}/submissions"
    study = {"kind": "INTERACTIVE", "params_json": '{"field": {}}'}
    await classroom.student.post(path, data={**study, "title": "Minha"})
    await classroom.other_student.post(path, data={**study, "title": "Dele"})
    mine = (await classroom.student.get(f"{path}/mine")).json()
    assert [submission["title"] for submission in mine] == ["Minha"]
