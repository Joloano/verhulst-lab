import re
from pathlib import Path
from typing import Any

from app.db.models import LessonPath
from tests.conftest import Account, ClassroomFixture

FRONTEND = Path(__file__).parents[2] / "frontend/src"


def path(classroom: ClassroomFixture, suffix: str = "") -> str:
    return f"/classrooms/{classroom.id}/lessons{suffix}"


async def send(
    account: Account, classroom: ClassroomFixture, where: str = "logistica/1/taxa", **changes: Any
) -> Any:
    body = {"answer": 5, "correct": True, "finished": True, "hints_used": 0, "label": "5"}
    return await account.http.put(
        f"/api/v1{path(classroom, f'/{where}')}", json={**body, **changes}
    )


async def test_attempts_are_counted_and_solving_is_final(classroom: ClassroomFixture) -> None:
    wrong = {"correct": False, "finished": False}
    await send(classroom.student, classroom, answer=0.5, label="0,5", **wrong)
    await send(classroom.student, classroom, answer=20, label="20", hints_used=1, **wrong)
    solved = (await send(classroom.student, classroom, hints_used=1)).json()
    assert (solved["solved"], solved["attempts"], solved["first_try"]) == (True, 3, False)
    again = (await send(classroom.student, classroom, answer=7, label="7", **wrong)).json()
    assert (again["solved"], again["finished"], again["attempts"]) == (True, True, 3)

    first = (await send(classroom.other_student, classroom)).json()
    assert first["first_try"] is True

    mine = (await classroom.student.get(path(classroom))).json()
    assert mine["released"] == {"logistica": 1}
    assert len(mine["responses"]) == 1
    overview = (await classroom.professor.get(path(classroom, "/logistica/overview"))).json()
    assert [s["name"] for s in overview["students"]] == ["ana", "bruno"]
    by_user = {r["user_id"]: r for r in overview["responses"]}
    assert by_user[classroom.student.id]["wrong_answers"] == ["0,5", "20"]


async def test_professor_sets_the_pace_of_each_path(classroom: ClassroomFixture) -> None:
    async def release(account: Account, lessons: str, released: int) -> int:
        url = f"/api/v1{path(classroom, '/release')}"
        body = {"path": lessons, "released": released}
        return (await account.http.put(url, json=body)).status_code

    async def try_step(where: str) -> int:
        answered: int = (await send(classroom.student, classroom, where)).status_code
        return answered

    assert await try_step("logistica/2/limite") == 403
    assert await try_step("decaimento/1/previsao") == 403
    assert await release(classroom.student, "logistica", 8) == 403
    assert await release(classroom.professor, "logistica", 2) == 200
    assert await try_step("logistica/2/limite") == 200
    # Abrir um percurso não abre nem fecha os outros.
    assert await try_step("decaimento/1/previsao") == 403
    assert await release(classroom.professor, "decaimento", 1) == 200
    assert await try_step("decaimento/1/previsao") == 200
    assert await try_step("massa-mola/1/previsao") == 403
    assert await release(classroom.professor, "astrologia", 1) == 422
    assert await try_step("astrologia/1/previsao") == 422

    released = (await classroom.student.get(path(classroom))).json()["released"]
    assert released == {"logistica": 2, "decaimento": 1}
    assert await release(classroom.professor, "decaimento", 0) == 200
    assert await try_step("decaimento/1/outra") == 403


async def test_each_path_keeps_its_own_answers(classroom: ClassroomFixture) -> None:
    url = f"/api/v1{path(classroom, '/release')}"
    await classroom.professor.http.put(url, json={"path": "decaimento", "released": 1})
    # A mesma etapa de duas aulas de mesmo número são duas respostas.
    await send(classroom.student, classroom, "logistica/1/previsao", answer="lago")
    await send(classroom.student, classroom, "decaimento/1/previsao", answer="césio")

    async def mine() -> list[Any]:
        found: list[Any] = (await classroom.student.get(path(classroom))).json()["responses"]
        return found

    expected = [("logistica", "lago"), ("decaimento", "césio")]
    assert [(r["path"], r["answer"]) for r in await mine()] == expected
    # A mais recente vem por último, mesmo que a resposta já existisse.
    await send(classroom.student, classroom, "logistica/1/previsao", answer="lago")
    assert [(r["path"], r["answer"]) for r in await mine()] == expected[::-1]
    seen = (await classroom.professor.get(path(classroom, "/decaimento/overview"))).json()
    assert [r["answer"] for r in seen["responses"]] == ["césio"]
    feedback = (
        f"/api/v1{path(classroom, f'/decaimento/1/previsao/feedback/{classroom.student.id}')}"
    )
    await classroom.professor.http.put(feedback, json={"body": "Boa previsão."})
    assert {r["path"]: r["feedback"] for r in await mine()} == {
        "logistica": None,
        "decaimento": "Boa previsão.",
    }


async def test_open_answers_receive_feedback(classroom: ClassroomFixture) -> None:
    await send(
        classroom.student,
        classroom,
        "logistica/1/por-que",
        answer="Porque acaba o espaço",
        correct=None,
    )
    url = f"/api/v1{path(classroom, f'/logistica/1/por-que/feedback/{classroom.student.id}')}"
    denied = await classroom.other_student.http.put(url, json={"body": "x"})
    assert denied.status_code == 403
    given = await classroom.professor.http.put(url, json={"body": "Boa! E a comida?"})
    assert given.status_code == 200
    [mine] = (await classroom.student.get(path(classroom))).json()["responses"]
    assert (mine["feedback"], mine["attempts"], mine["solved"]) == ("Boa! E a comida?", 0, False)
    missing = await classroom.professor.http.put(
        url.replace(classroom.student.id, classroom.other_student.id), json={"body": "x"}
    )
    assert missing.status_code == 404


async def test_access_and_limits(classroom: ClassroomFixture) -> None:
    for account in (classroom.student, classroom.outsider):
        assert (await account.get(path(classroom, "/logistica/overview"))).status_code == 403
    assert (await classroom.outsider.get(path(classroom))).status_code == 403
    assert (await send(classroom.outsider, classroom)).status_code == 403
    assert (await send(classroom.professor, classroom)).status_code == 403
    assert (await send(classroom.student, classroom, answer="x" * 11_000)).status_code == 422
    assert (await send(classroom.student, classroom, "logistica/1/INVALIDO")).status_code == 422
    assert (await send(classroom.student, classroom, "logistica/99/taxa")).status_code == 422


def test_the_paths_are_the_ones_the_interface_has() -> None:
    source = (FRONTEND / "api/lessons.ts").read_text("utf-8")
    declared = re.search(r"export type PathId = (.*?);", source)
    assert declared is not None
    assert re.findall(r'"([^"]+)"', declared[1]) == [path.value for path in LessonPath]
