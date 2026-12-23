from tests.conftest import Account, ClassroomFixture


def path(classroom: ClassroomFixture, student: Account) -> str:
    return f"/classrooms/{classroom.id}/conversations/{student.id}"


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
    assert (await helena.get(thread)).json()[0]["read_at"] is not None
    assert (await helena.post(thread, json={"body": "Boa pergunta."})).status_code == 201

    # O aluno só vê a própria conversa, com a resposta ainda não lida.
    (mine,) = (await ana.get(index)).json()
    assert (mine["unread"], mine["awaiting_reply"]) == (1, False)
    bodies = [m["body"] for m in (await ana.get(thread)).json()]
    assert bodies == ["Por que $K$ é constante?", "Boa pergunta."]


async def test_reading_your_own_message_does_not_mark_it(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    await classroom.student.post(thread, json={"body": "Oi"})
    await classroom.student.post(f"{thread}/read")
    assert (await classroom.professor.get(thread)).json()[0]["read_at"] is None


async def test_conversations_are_private(classroom: ClassroomFixture) -> None:
    thread = path(classroom, classroom.student)
    await classroom.student.post(thread, json={"body": "Particular"})
    for intruder in (classroom.other_student, classroom.outsider):
        assert (await intruder.get(thread)).status_code == 403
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
