"""Rascunhos do Estúdio no servidor."""

import asyncio
from typing import Any
from uuid import UUID, uuid4

from fastapi import FastAPI
from httpx import Response
from sqlalchemy import select

from app.db.models import Draft
from tests.conftest import Account, ClassroomFixture
from tests.test_accounts import PASSWORD
from tests.test_removal import send

WORK = '{"title":"Lista 1","steps":"Separei."}'


async def put(account: Account, url: str, content: str | None, base: Any = None) -> Response:
    body = {"content": content, "base": base}
    return await account.http.put(f"/api/v1{url}", json=body)


async def test_a_draft_follows_its_author_and_nobody_else(classroom: ClassroomFixture) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    room = f"/classrooms/{classroom.id}"
    exercise = (await helena.post(f"{room}/exercises", data={"title": "Lista"})).json()["id"]
    url = f"{room}/drafts/{exercise}"
    assert (await ana.get(url)).json() == {"content": None, "version": None}

    first = (await put(ana, url, WORK)).json()["version"]
    assert (await ana.get(url)).json() == {"content": WORK, "version": first}
    # Um por exercício: o estudo livre é outro.
    assert (await ana.get(f"{room}/drafts/livre")).json()["content"] is None
    for other in (bruno, helena):
        assert (await other.get(url)).json()["content"] is None
    assert (await classroom.outsider.get(url)).status_code == 403
    assert (await put(classroom.outsider, url, WORK)).status_code == 403

    second = (await put(ana, url, '{"title":"Outro"}', first)).json()["version"]
    assert second > first
    # Uma aba que ficou para trás não grava por cima, nem apaga.
    for content in (WORK, None):
        assert (await put(ana, url, content, first)).status_code == 409
        assert (await put(ana, url, content)).status_code == 409
    assert (await ana.get(url)).json()["content"] == '{"title":"Outro"}'

    assert (await put(ana, url, None, second)).json() == {"version": None}
    assert (await ana.get(url)).json() == {"content": None, "version": None}
    assert (await put(ana, url, None)).json() == {"version": None}


async def test_drafts_have_a_known_place_and_a_limit(classroom: ClassroomFixture) -> None:
    ana, room = classroom.student, f"/classrooms/{classroom.id}/drafts"
    for slot in ("calor", "corda", f"solucao-{uuid4()}", f"grafico-{uuid4()}"):
        assert (await put(ana, f"{room}/{slot}", WORK)).status_code == 200, slot
    for slot in ("outro", f"aula-{uuid4()}", "a" * 36):
        assert (await put(ana, f"{room}/{slot}", WORK)).status_code == 422, slot
    assert (await put(ana, f"{room}/livre", "a" * 100_001)).status_code == 422


async def test_two_tabs_starting_together_do_not_overwrite(
    classroom: ClassroomFixture, app: FastAPI
) -> None:
    ana, url = classroom.student, f"/classrooms/{classroom.id}/drafts/livre"
    place = {"user_id": UUID(ana.id), "classroom_id": UUID(classroom.id), "slot": "livre"}
    async with app.state.sessions() as other_tab:
        other_tab.add(Draft(**place, content=WORK))
        await other_tab.flush()
        # Nenhuma das duas via a outra ao começar a gravar.
        saving = asyncio.create_task(put(ana, url, "{}"))
        await asyncio.sleep(0.2)
        assert not saving.done()
        await other_tab.commit()
    assert (await saving).status_code == 409
    assert (await ana.get(url)).json()["content"] == WORK


async def test_drafts_go_with_what_they_came_from(classroom: ClassroomFixture) -> None:
    ana, helena = classroom.student, classroom.professor
    room = f"/classrooms/{classroom.id}"
    exercise = (await helena.post(f"{room}/exercises", data={"title": "Lista"})).json()["id"]
    sent = (await send(classroom, ana))["id"]
    urls = [f"{room}/drafts/{slot}" for slot in (exercise, f"solucao-{sent}", "livre")]
    for url in urls:
        assert (await put(ana, url, WORK)).status_code == 200
    assert (await helena.delete(f"/exercises/{exercise}")).status_code == 204
    assert (await ana.delete(f"/submissions/{sent}")).status_code == 204
    left = [(await ana.get(url)).json()["content"] for url in urls]
    assert left == [None, None, WORK]


async def test_closing_the_account_erases_the_drafts(
    classroom: ClassroomFixture, app: FastAPI
) -> None:
    ana, bruno = classroom.student, classroom.other_student
    for account in (ana, bruno):
        await put(account, f"/classrooms/{classroom.id}/drafts/livre", WORK)
    closed = await ana.post("/auth/me/delete", json={"current_password": PASSWORD})
    assert closed.status_code == 204
    async with app.state.sessions() as db:
        left = await db.scalars(select(Draft.user_id))
        assert [str(user_id) for user_id in left] == [bruno.id]
