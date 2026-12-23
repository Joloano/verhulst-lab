from typing import Any

from tests.conftest import Account, ClassroomFixture


def path(classroom: ClassroomFixture, suffix: str = "") -> str:
    return f"/classrooms/{classroom.id}/lessons{suffix}"


async def send(
    account: Account, classroom: ClassroomFixture, where: str = "1/taxa", **changes: Any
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
    assert mine["released"] == 1
    assert len(mine["responses"]) == 1
    overview = (await classroom.professor.get(path(classroom, "/overview"))).json()
    assert [s["name"] for s in overview["students"]] == ["ana", "bruno"]
    by_user = {r["user_id"]: r for r in overview["responses"]}
    assert by_user[classroom.student.id]["wrong_answers"] == ["0,5", "20"]


async def test_professor_sets_the_pace(classroom: ClassroomFixture) -> None:
    assert (await send(classroom.student, classroom, "2/limite")).status_code == 403
    release = f"/api/v1{path(classroom, '/release')}"
    denied = await classroom.student.http.put(release, json={"released": 8})
    assert denied.status_code == 403
    assert (await classroom.professor.http.put(release, json={"released": 2})).status_code == 200
    assert (await send(classroom.student, classroom, "2/limite")).status_code == 200


async def test_open_answers_receive_feedback(classroom: ClassroomFixture) -> None:
    await send(
        classroom.student, classroom, "1/por-que", answer="Porque acaba o espaço", correct=None
    )
    url = f"/api/v1{path(classroom, f'/1/por-que/feedback/{classroom.student.id}')}"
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
        assert (await account.get(path(classroom, "/overview"))).status_code == 403
    assert (await classroom.outsider.get(path(classroom))).status_code == 403
    assert (await send(classroom.outsider, classroom)).status_code == 403
    assert (await send(classroom.professor, classroom)).status_code == 403
    assert (await send(classroom.student, classroom, answer="x" * 11_000)).status_code == 422
    assert (await send(classroom.student, classroom, "1/INVALIDO")).status_code == 422
    assert (await send(classroom.student, classroom, "99/taxa")).status_code == 422
