from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from fastapi import FastAPI
from sqlalchemy import insert

from app.db.models import Message
from tests.conftest import Account, ClassroomFixture


def path(classroom: ClassroomFixture, student: Account) -> str:
    return f"/classrooms/{classroom.id}/conversations/{student.id}"


async def messages(who: Account, thread: str, **params: Any) -> Any:
    response = await who.get(thread, params=params)
    assert response.status_code == 200, response.text
    return response.json()


async def fill(app: FastAPI, classroom: ClassroomFixture, count: int) -> list[str]:
    """Conversa antiga e longa; devolve os textos em ordem."""
    start = datetime.now(UTC) - timedelta(days=30)
    authors = (UUID(classroom.student.id), UUID(classroom.professor.id))
    rows = [
        {
            "id": uuid4(),
            "classroom_id": UUID(classroom.id),
            "student_id": UUID(classroom.student.id),
            "author_id": authors[i % 2],
            "body": f"mensagem {i}",
            # Três por instante: a ordem precisa do desempate, também entre as páginas.
            "created_at": start + timedelta(minutes=i // 3),
        }
        for i in range(count)
    ]
    async with app.state.engine.begin() as connection:
        await connection.execute(insert(Message), rows)
    return [row["body"] for row in sorted(rows, key=lambda row: (row["created_at"], row["id"]))]


async def test_long_conversations_can_be_read_to_the_start(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    written = await fill(app, classroom, 230)
    thread = path(classroom, classroom.student)
    page = await messages(classroom.student, thread)
    seen = [m["body"] for m in page["items"]]
    assert seen == written[-len(seen) :]
    pages = 1
    while page["has_earlier"]:
        page = await messages(classroom.student, thread, before=page["items"][0]["id"])
        seen = [m["body"] for m in page["items"]] + seen
        pages += 1
    assert (seen, pages) == (written, 5)
    # Exatamente uma página: não há nada antes.
    first_of_last = (await messages(classroom.student, thread))["items"][0]["id"]
    assert len((await messages(classroom.student, thread, before=first_of_last))["items"]) == 50


async def test_later_queries_bring_only_what_changed(
    app: FastAPI, classroom: ClassroomFixture
) -> None:
    ana, helena, thread = classroom.student, classroom.professor, path(classroom, classroom.student)
    await fill(app, classroom, 230)
    changes = f"{thread}/changes"
    as_of = (await messages(ana, thread))["as_of"]
    assert (await messages(ana, changes, since=as_of))["items"] == []

    await helena.post(thread, json={"body": "Nova"})
    news = await messages(ana, changes, since=as_of)
    assert [m["body"] for m in news["items"]] == ["Nova"]

    # A leitura também é uma mudança, inclusive nas mensagens que não estão na tela.
    await ana.post(f"{thread}/read")
    read = (await messages(helena, changes, since=as_of))["items"]
    assert len(read) == 116
    assert all(m["author_id"] == helena.id and m["read_at"] for m in read)


async def test_paging_stays_inside_the_conversation(classroom: ClassroomFixture) -> None:
    mine, other = path(classroom, classroom.student), path(classroom, classroom.other_student)
    sent = (await classroom.student.post(mine, json={"body": "Particular"})).json()
    outside = await classroom.other_student.get(other, params={"before": sent["id"]})
    assert outside.status_code == 404
    for moment, status in (("ontem", 422), ("2026-01-01T00:00:00", 422)):
        response = await classroom.student.get(f"{mine}/changes", params={"since": moment})
        assert response.status_code == status
    everything = await messages(classroom.student, f"{mine}/changes", since="0001-01-01T00:00:00Z")
    assert [m["body"] for m in everything["items"]] == ["Particular"]


async def test_student_asks_and_professor_answers(classroom: ClassroomFixture) -> None:
    ana, helena = classroom.student, classroom.professor
    thread = path(classroom, ana)
    index = f"/classrooms/{classroom.id}/conversations"

    sent = await ana.post(thread, json={"body": "  Por que $K$ é constante?  "})
    assert sent.status_code == 201
    assert sent.json()["body"] == "Por que $K$ é constante?"

    listed = {c["student"]["name"]: c for c in (await helena.get(index)).json()}
    assert set(listed) == {"ana", "bruno"}
    assert (listed["ana"]["unread"], listed["ana"]["awaiting_reply"]) == (1, True)
    assert (listed["bruno"]["unread"], listed["bruno"]["last_at"]) == (0, None)

    assert (await helena.post(f"{thread}/read")).status_code == 204
    assert (await messages(helena, thread))["items"][0]["read_at"] is not None
    assert (await helena.post(thread, json={"body": "Boa pergunta."})).status_code == 201

    # O aluno só vê a própria conversa, com a resposta ainda não lida.
    (mine,) = (await ana.get(index)).json()
    assert (mine["unread"], mine["awaiting_reply"]) == (1, False)
    bodies = [m["body"] for m in (await messages(ana, thread))["items"]]
    assert bodies == ["Por que $K$ é constante?", "Boa pergunta."]


async def test_reading_your_own_message_does_not_mark_it(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    await classroom.student.post(thread, json={"body": "Oi"})
    await classroom.student.post(f"{thread}/read")
    assert (await messages(classroom.professor, thread))["items"][0]["read_at"] is None


async def test_conversations_are_private(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    await classroom.student.post(thread, json={"body": "Particular"})
    for intruder in (classroom.other_student, classroom.outsider):
        assert (await intruder.get(thread)).status_code == 403
        recent = await intruder.get(f"{thread}/changes", params={"since": "2026-01-01T00:00:00Z"})
        assert recent.status_code == 403
        assert (await intruder.post(thread, json={"body": "x"})).status_code == 403
        assert (await intruder.post(f"{thread}/read")).status_code == 403
    index = f"/classrooms/{classroom.id}/conversations"
    assert (await classroom.outsider.get(index)).status_code == 403
    (own,) = (await classroom.other_student.get(index)).json()
    assert own["student"]["name"] == "bruno"


async def test_only_students_of_the_class_have_a_conversation(classroom: ClassroomFixture) -> None:
    for person in (classroom.professor, classroom.outsider):
        response = await classroom.professor.post(path(classroom, person), json={"body": "x"})
        assert response.status_code == 404
    student = classroom.student
    removed = await classroom.professor.delete(f"/classrooms/{classroom.id}/students/{student.id}")
    assert removed.status_code == 200
    assert (await student.get(path(classroom, student))).status_code == 403


async def test_messages_are_validated_and_limited(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    assert (await classroom.student.post(thread, json={"body": "  "})).status_code == 422
    assert (await classroom.student.post(thread, json={"body": "x" * 4001})).status_code == 422
    codes = [
        (await classroom.student.post(thread, json={"body": "oi"})).status_code for _ in range(31)
    ]
    assert codes == [201] * 30 + [429]


async def test_closing_the_account_erases_the_conversation(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    await classroom.student.post(thread, json={"body": "Particular"})
    proof = {"current_password": "senha-segura"}
    assert (await classroom.student.post("/auth/me/delete", json=proof)).status_code == 204
    assert (await classroom.professor.get(thread)).status_code == 404
