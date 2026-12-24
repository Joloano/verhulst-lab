import json
from datetime import UTC, datetime, timedelta
from typing import Any

from tests.conftest import Account, ClassroomFixture
from tests.test_classroom_flow import LATEX, PDF, png


def when(**delta: float) -> str:
    return (datetime.now(UTC) + timedelta(**delta)).isoformat()


def plan(**changes: Any) -> dict[str, Any]:
    return {"title": "Rodada 1", "focus": "EDOs separáveis", "deadline": when(days=7), **changes}


async def open_round(classroom: ClassroomFixture) -> tuple[str, str]:
    """Cria uma rodada com um exercício e devolve os dois ids."""
    created = await classroom.professor.post(f"/classrooms/{classroom.id}/rounds", json=plan())
    assert created.status_code == 201, created.text
    round_id = created.json()["id"]
    exercise = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "Datar um fóssil", "round_id": round_id},
    )
    assert exercise.status_code == 201, exercise.text
    assert exercise.json()["round"]["is_open"] is True
    return round_id, exercise.json()["id"]


async def solve(classroom: ClassroomFixture, who: Account, exercise: str, **data: Any) -> Any:
    response = await who.post(
        f"/classrooms/{classroom.id}/submissions",
        data={
            "kind": "PDF",
            "title": "Solução",
            "exercise_id": exercise,
            "theory_md": "Separação de variáveis",
            **data,
        },
        files={"file": ("s.pdf", PDF, "application/pdf")},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def close(classroom: ClassroomFixture, round_id: str) -> None:
    done = await classroom.professor.http.put(f"/api/v1/rounds/{round_id}", json=plan(closes=True))
    assert done.status_code == 200
    assert done.json()["is_open"] is False


async def test_solutions_stay_sealed_until_the_deadline(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    sent = await solve(classroom, ana, exercise)
    assert sent["sealed_until"] is not None
    graph = await ana.post(
        f"/classrooms/{classroom.id}/graphs",
        data={"title": "Pista", "confirmed_latex": LATEX, "exercise_id": exercise},
        files={"snapshot": ("s.png", png(), "image/png")},
    )
    secrets = [
        f"/submissions/{sent['id']}",
        f"/submissions/{sent['id']}/comments",
        f"/attachments/{sent['attachments'][0]['id']}/file",
        f"/graphs/{graph.json()['id']}",
        f"/graphs/{graph.json()['id']}/snapshot",
    ]
    rounds, feed, graphs = (f"/classrooms/{classroom.id}/{p}" for p in ("rounds", "feed", "graphs"))

    async def seen(who: Account) -> tuple[int, int, int]:
        return (
            len((await who.get(rounds)).json()["rounds"][0]["deliveries"]),
            sum(i["type"] == "SUBMISSION" for i in (await who.get(feed)).json()["items"]),
            len((await who.get(graphs)).json()),
        )

    assert [(await bruno.get(path)).status_code for path in secrets] == [403] * 5
    assert await seen(bruno) == (0, 0, 0)
    for allowed in (ana, helena):
        assert [(await allowed.get(path)).status_code for path in secrets] == [200] * 5
        assert await seen(allowed) == (1, 1, 1)

    await close(classroom, round_id)
    assert [(await bruno.get(path)).status_code for path in secrets] == [200] * 5
    assert await seen(bruno) == (1, 1, 1)
    opened = (await bruno.get(secrets[0])).json()
    assert opened["sealed_until"] is None
    assert opened["theory_md"] == "Separação de variáveis"


async def test_an_open_round_only_closes_when_asked(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    await solve(classroom, classroom.student, exercise)

    async def save(**changes: Any) -> Any:
        return await classroom.professor.http.put(
            f"/api/v1/rounds/{round_id}", json=plan(**changes)
        )

    async def seen_by_peer() -> int:
        listed = await classroom.other_student.get(f"/classrooms/{classroom.id}/rounds")
        return len(listed.json()["rounds"][0]["deliveries"])

    # Um engano na data, como deixar o ano antigo, não abre as soluções.
    mistake = await save(title="Outro nome", deadline=when(days=-330))
    assert (mistake.status_code, await seen_by_peer()) == (409, 0)
    path = f"/classrooms/{classroom.id}/rounds"
    assert (await classroom.professor.get(path)).json()["rounds"][0]["title"] == "Rodada 1"

    # Vale o relógio do servidor, mesmo que o computador de quem encerra esteja adiantado.
    closed = (await save(deadline=when(minutes=10), closes=True)).json()
    assert closed["is_open"] is False
    assert datetime.fromisoformat(closed["deadline"]) <= datetime.now(UTC)
    assert await seen_by_peer() == 1

    # Encerrada, ela aceita correções sem perguntar de novo, inclusive no próprio prazo.
    earlier = when(days=-2)
    fixed = await save(title="Rodada um", deadline=earlier)
    assert (fixed.status_code, fixed.json()["title"]) == (200, "Rodada um")
    assert datetime.fromisoformat(fixed.json()["deadline"]) == datetime.fromisoformat(earlier)


async def test_private_and_late_solutions(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    await solve(classroom, classroom.student, exercise, visibility="PRIVATE")
    await close(classroom, round_id)
    await solve(classroom, classroom.student, exercise)
    path = f"/classrooms/{classroom.id}/rounds"
    # Vale a entregue a tempo; quem não pode vê-la fica com a que o autor abriu depois.
    (item,) = (await classroom.professor.get(path)).json()["rounds"]
    assert [d["late"] for d in item["deliveries"]] == [False]
    (seen,) = (await classroom.other_student.get(path)).json()["rounds"]
    assert [d["late"] for d in seen["deliveries"]] == [True]


async def test_only_the_professor_plans_and_sees_who_is_missing(
    classroom: ClassroomFixture,
) -> None:
    round_id, exercise = await open_round(classroom)
    path = f"/classrooms/{classroom.id}/rounds"
    student = classroom.student
    assert (await student.post(path, json=plan())).status_code == 403
    assert (await student.http.put(f"/api/v1/rounds/{round_id}", json=plan())).status_code == 403
    assert (await student.delete(f"/rounds/{round_id}")).status_code == 403
    assert (await classroom.outsider.get(path)).status_code == 403
    assert (await student.get(path)).json()["students"] == []
    names = [s["name"] for s in (await classroom.professor.get(path)).json()["students"]]
    assert names == ["ana", "bruno"]

    past = await classroom.professor.post(path, json=plan(deadline=when(days=-1)))
    assert past.status_code == 422
    naive = await classroom.professor.post(path, json=plan(deadline="2030-01-01T10:00:00"))
    assert naive.status_code == 422

    # Sem a rodada, o problema continua no mural.
    assert (await classroom.professor.delete(f"/rounds/{round_id}")).status_code == 204
    assert (await student.get(f"/exercises/{exercise}")).json()["round"] is None


async def test_exercise_only_joins_a_round_of_its_classroom(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    other = (await classroom.professor.post("/classrooms", json={"title": "Outra"})).json()["id"]
    wrong = await classroom.professor.post(
        f"/classrooms/{other}/exercises", data={"title": "X", "round_id": round_id}
    )
    assert wrong.status_code == 404
    moved = await classroom.professor.patch(f"/exercises/{exercise}", json={"round_id": None})
    assert moved.json()["round"] is None
    assert json.loads(moved.text)["title"] == "Datar um fóssil"
