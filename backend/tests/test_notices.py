"""Avisos por e-mail."""

import asyncio
import smtplib
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.models import SentNotice
from app.services.notices import send_notices, watch_notices
from tests.conftest import Account, ClassroomFixture
from tests.test_accounts import PASSWORD
from tests.test_notebooks import save, start

ALL = ["round", "deadline", "reply", "feedback"]
MINUTE, HOUR, DAY = timedelta(minutes=1), timedelta(hours=1), timedelta(days=1)


class Outbox:
    def __init__(self) -> None:
        self.messages: list[tuple[str, str, str]] = []
        self.failures: dict[str, Exception] = {}

    async def send(self, to: str, subject: str, body: str) -> None:
        await asyncio.sleep(0)
        if to in self.failures:
            raise self.failures[to]
        self.messages.append((to, subject, body))

    def take(self) -> dict[str, tuple[str, str]]:
        """O que chegou a cada pessoa desde a última consulta."""
        taken = {to.split("@")[0]: (subject, body) for to, subject, body in self.messages}
        assert len(taken) == len(self.messages), "alguém recebeu mais de uma mensagem"
        self.messages.clear()
        return taken


type Cycle = Callable[..., Awaitable[dict[str, tuple[str, str]]]]


@pytest.fixture
def outbox() -> Outbox:
    return Outbox()


@pytest.fixture
def cycle(app: FastAPI, outbox: Outbox) -> Cycle:
    """Roda um ciclo, como se `later` já tivesse passado, e devolve o que cada pessoa recebeu."""

    async def run(later: timedelta = 11 * MINUTE) -> dict[str, tuple[str, str]]:
        now = datetime.now(UTC) + later
        await send_notices(app.state.engine, outbox, app.state.settings, now)
        return outbox.take()

    return run


async def open_round(
    classroom: ClassroomFixture, lasts: timedelta, problems: int = 1
) -> tuple[str, list[str]]:
    helena, room = classroom.professor, f"/classrooms/{classroom.id}"
    deadline = datetime.now(UTC) + lasts
    body = {"title": "Rodada 1", "deadline": deadline.isoformat()}
    round_id = (await helena.post(f"{room}/rounds", json=body)).json()["id"]
    exercises = []
    for number in range(problems):
        data = {"title": f"Problema {number}", "round_id": round_id}
        exercises.append((await helena.post(f"{room}/exercises", data=data)).json()["id"])
    return round_id, exercises


async def deliver(classroom: ClassroomFixture, who: Account, exercise: str) -> None:
    data = {"kind": "INTERACTIVE", "title": "S", "equation_latex": "y'=y", "exercise_id": exercise}
    response = await who.post(f"/classrooms/{classroom.id}/submissions", data=data)
    assert response.status_code == 201, response.text


async def test_a_new_round_is_announced_once(
    classroom: ClassroomFixture, cycle: Cycle, settings: Settings
) -> None:
    helena, room = classroom.professor, f"/classrooms/{classroom.id}"
    round_id, _ = await open_round(classroom, 5 * DAY, problems=0)
    # Sem problemas, ainda não há o que fazer nela.
    assert await cycle() == {}
    data = {"title": "Datação", "round_id": round_id, "statement_md": "Segredo do enunciado"}
    await helena.post(f"{room}/exercises", data=data)
    await helena.post(f"{room}/exercises", data={**data, "title": "Café"})
    # O professor ainda pode estar montando a rodada.
    assert await cycle(5 * MINUTE) == {}

    received = await cycle()
    assert received.keys() == {"ana", "bruno"}
    subject, body = received["ana"]
    assert subject == "Nova rodada em EDO I"
    assert "Rodada 1 está aberta em EDO I, com 2 problemas." in body
    assert f"{settings.public_url}/#rodadas/{classroom.id}" in body
    assert "Segredo" not in body
    assert await cycle() == {}
    assert await cycle(DAY) == {}


async def test_dates_are_written_in_the_school_time(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    body = {"title": "Rodada 1", "deadline": "2099-07-01T02:59:00Z"}
    room = f"/classrooms/{classroom.id}"
    created = (await classroom.professor.post(f"{room}/rounds", json=body)).json()
    data = {"title": "P", "round_id": created["id"]}
    await classroom.professor.post(f"{room}/exercises", data=data)
    _, text = (await cycle())["ana"]
    assert "O prazo termina em 30/06/2099, às 23h59." in text


async def test_the_eve_reaches_only_who_still_has_something_to_deliver(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    round_id, exercises = await open_round(classroom, 3 * DAY, problems=2)
    await cycle()
    for exercise in exercises:
        await deliver(classroom, ana, exercise)
    await deliver(classroom, bruno, exercises[0])
    assert await cycle(DAY) == {}

    received = await cycle(2 * DAY + HOUR)
    assert received.keys() == {"bruno"}
    subject, body = received["bruno"]
    assert subject == "Prazo perto do fim em EDO I"
    assert "Você ainda não entregou 1 problema de Rodada 1, em EDO I." in body
    assert await cycle(2 * DAY + 2 * HOUR) == {}

    # Adiado o prazo, a véspera é outra.
    later = (datetime.now(UTC) + 6 * DAY).isoformat()
    change = {"title": "Rodada 1", "deadline": later}
    changed = await helena.http.put(f"/api/v1/rounds/{round_id}", json=change)
    assert changed.status_code == 200, changed.text
    assert await cycle(3 * DAY) == {}
    assert (await cycle(5 * DAY + HOUR)).keys() == {"bruno"}
    assert await cycle(6 * DAY + HOUR) == {}


async def test_a_short_round_has_a_single_notice(classroom: ClassroomFixture, cycle: Cycle) -> None:
    await open_round(classroom, 20 * HOUR)
    assert (await cycle()).keys() == {"ana", "bruno"}
    assert await cycle(HOUR) == {}


async def test_a_reply_is_announced_without_its_content(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    ana, helena = classroom.student, classroom.professor
    talk = f"/classrooms/{classroom.id}/conversations/{ana.id}"
    await ana.post(talk, json={"body": "Não entendi a meia-vida"})
    assert await cycle() == {}
    await helena.post(talk, json={"body": "Veja a página 12"})
    # Quem está com a tela aberta lê antes de o aviso sair.
    assert await cycle(5 * MINUTE) == {}
    received = await cycle()
    assert received.keys() == {"ana"}
    subject, body = received["ana"]
    assert subject == "Resposta do professor em EDO I"
    assert "meia-vida" not in body
    assert "página 12" not in body
    assert f"#duvidas/{classroom.id}" in body

    # Enquanto ela não ler, outras respostas não viram outros e-mails.
    await helena.post(talk, json={"body": "E a 13"})
    assert await cycle() == {}
    assert (await ana.post(f"{talk}/read")).status_code == 204
    assert await cycle() == {}
    await helena.post(talk, json={"body": "Conseguiu?"})
    assert (await cycle()).keys() == {"ana"}


async def test_feedback_on_a_notebook_is_announced(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    ana, helena = classroom.student, classroom.professor
    notebook = (await save(ana, await start(classroom, ana), shared=True)).json()
    path = f"/notebooks/{notebook['id']}/feedback"
    await helena.http.put(f"/api/v1{path}", json={"feedback": "Cite Zill"})
    received = await cycle()
    assert received.keys() == {"ana"}
    subject, body = received["ana"]
    assert subject == "Nova devolutiva no seu caderno de pesquisa"
    assert "Zill" not in body
    assert await cycle() == {}
    await helena.http.put(f"/api/v1{path}", json={"feedback": "Agora sim"})
    assert (await ana.post(f"{path}/read")).status_code == 204
    assert await cycle() == {}


async def test_each_person_chooses_what_to_receive(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    assert (await ana.get("/auth/me")).json()["muted_notices"] == []

    async def mute(who: Account, *kinds: str) -> Any:
        return await who.http.put("/api/v1/auth/me/notices", json={"muted": list(kinds)})

    chosen = await mute(ana, "round", "round")
    assert (chosen.status_code, chosen.json()["muted_notices"]) == (200, ["round"])
    assert (await mute(ana, "outro")).status_code == 422
    await open_round(classroom, 5 * DAY)
    assert (await cycle()).keys() == {"bruno"}
    # Os outros avisos dela continuam ligados.
    talk = f"/classrooms/{classroom.id}/conversations/{ana.id}"
    await helena.post(talk, json={"body": "Oi"})
    assert (await cycle()).keys() == {"ana"}
    await mute(bruno, *ALL)
    assert (await cycle(4 * DAY + HOUR)).keys() == {"ana"}


async def test_accounts_that_cannot_receive_are_left_alone(
    classroom: ClassroomFixture, cycle: Cycle
) -> None:
    """Sem e-mail, com a conta encerrada ou em uma turma arquivada."""
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    change = {"name": "Ana", "registration": "1000002", "email": None, "current_password": PASSWORD}
    assert (await ana.patch("/auth/me", json=change)).status_code == 200
    round_id, _ = await open_round(classroom, 5 * DAY)
    room = f"/classrooms/{classroom.id}"
    assert (await helena.patch(room, json={"archived": True})).status_code == 200
    assert await cycle() == {}
    await helena.patch(room, json={"archived": False})
    assert (await cycle()).keys() == {"bruno"}
    # Quem não recebe continua usando o sistema como antes.
    assert [r["id"] for r in (await ana.get(f"{room}/rounds")).json()["rounds"]] == [round_id]
    closed = await bruno.post("/auth/me/delete", json={"current_password": PASSWORD})
    assert closed.status_code == 204
    assert await cycle(4 * DAY + HOUR) == {}


async def test_an_outage_delays_the_notices_but_a_bad_address_does_not(
    classroom: ClassroomFixture, cycle: Cycle, outbox: Outbox, caplog: pytest.LogCaptureFixture
) -> None:
    await open_round(classroom, 5 * DAY)
    everyone = ("ana@example.com", "bruno@example.com")
    outbox.failures = {to: ConnectionRefusedError() for to in everyone}
    with caplog.at_level("INFO", logger="verhulst.audit"):
        assert await cycle() == {}
        # Com o servidor de e-mail fora do ar, não insiste com cada pessoa.
        assert caplog.text.count("notice.send_failed") == 1
        outbox.failures = {everyone[0]: smtplib.SMTPRecipientsRefused({everyone[0]: (550, b"")})}
        assert (await cycle()).keys() == {"bruno"}
        assert "notice.refused" in caplog.text
        assert "example.com" not in caplog.text
    outbox.failures = {}
    assert await cycle() == {}


async def test_two_processes_do_not_send_twice(
    classroom: ClassroomFixture, app: FastAPI, outbox: Outbox
) -> None:
    await open_round(classroom, 5 * DAY)
    now = datetime.now(UTC) + 11 * MINUTE
    counts = await asyncio.gather(
        *(send_notices(app.state.engine, outbox, app.state.settings, now) for _ in range(3))
    )
    assert sum(counts) == 2
    assert outbox.take().keys() == {"ana", "bruno"}


async def test_old_records_are_erased(
    classroom: ClassroomFixture, cycle: Cycle, app: FastAPI
) -> None:
    await open_round(classroom, 40 * DAY)
    await cycle()
    await cycle(30 * DAY)
    async with app.state.sessions() as db:
        assert await db.scalar(SentNotice.__table__.select().limit(1)) is None


async def test_a_failed_cycle_does_not_stop_the_next(
    app: FastAPI, outbox: Outbox, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    calls = 0

    async def flaky(*_: object) -> int:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise ConnectionError("banco fora do ar")
        return 0

    monkeypatch.setattr("app.services.notices.send_notices", flaky)
    settings = app.state.settings.model_copy(update={"notice_interval_seconds": 0})
    with caplog.at_level("INFO", logger="verhulst.audit"):
        task = asyncio.create_task(watch_notices(app.state.engine, outbox, settings))
        async with asyncio.timeout(5):
            while calls < 3:  # noqa: ASYNC110
                await asyncio.sleep(0)
        task.cancel()
    assert caplog.text.count("notice.cycle_failed") == 1


def test_an_unknown_timezone_does_not_start() -> None:
    with pytest.raises(ValueError, match="TIMEZONE"):
        Settings(timezone="Brasil/Capital")


async def test_a_title_cannot_add_headers(classroom: ClassroomFixture, cycle: Cycle) -> None:
    room = f"/classrooms/{classroom.id}"
    change = {"title": "EDO I\nBcc: x@example.com"}
    assert (await classroom.professor.patch(room, json=change)).status_code == 200
    await open_round(classroom, 5 * DAY)
    subject, _ = (await cycle())["ana"]
    assert subject == "Nova rodada em EDO I Bcc: x@example.com"
