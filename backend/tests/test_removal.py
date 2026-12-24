"""Excluir o que foi publicado, sem revelar o que a turma não via."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from sqlalchemy import select

from app.db.models import ActivityResponse
from tests.conftest import Account, ClassroomFixture
from tests.test_accounts import PASSWORD
from tests.test_classroom_flow import LATEX, PDF, png
from tests.test_lessons import send as answer_lesson
from tests.test_rounds import close, open_round, solve

RECT = {"x": 0.15, "y": 0.2, "w": 0.4, "h": 0.1}


async def send(classroom: ClassroomFixture, who: Account, **data: Any) -> Any:
    response = await who.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": "IMAGE", "title": "Foto errada", **data},
        files={"file": ("rg.png", png(), "image/png")},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def crop(classroom: ClassroomFixture, who: Account, submission: Any, **data: Any) -> str:
    """Salva um gráfico recortado do arquivo de um envio."""
    anchor = {
        "source_attachment_id": submission["attachments"][0]["id"],
        "source_page_number": 1,
        "crop_rect": json.dumps(RECT),
    }
    saved = await who.post(
        f"/classrooms/{classroom.id}/graphs",
        data={"title": "Recorte", "confirmed_latex": LATEX, **anchor, **data},
        files={"snapshot": ("s.png", png(), "image/png")},
    )
    assert saved.status_code == 201, saved.text
    return str(saved.json()["id"])


async def graphs(classroom: ClassroomFixture, who: Account) -> list[str]:
    listed = (await who.get(f"/classrooms/{classroom.id}/graphs")).json()
    return [item["id"] for item in listed]


def stored(folder: Path) -> list[Path]:
    return [path for path in folder.rglob("*") if path.is_file()]


async def test_author_or_professor_deletes_a_submission_with_file_and_comments(
    classroom: ClassroomFixture, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    for who in (classroom.student, classroom.professor):
        sent = await send(classroom, classroom.student)
        url = f"/submissions/{sent['id']}"
        file = f"/attachments/{sent['attachments'][0]['id']}/file"
        said = await classroom.other_student.post(f"{url}/comments", json={"body": "Oi"})
        assert len(stored(tmp_path)) == 1
        for stranger in (classroom.other_student, classroom.outsider):
            assert (await stranger.delete(url)).status_code == 403

        with caplog.at_level("INFO", logger="verhulst.audit"):
            assert (await who.delete(url)).status_code == 204
        record = json.loads(caplog.records[-1].message)
        assert (record["event"], record["user_id"]) == ("submission.deleted", who.id)
        assert record["author_id"] == classroom.student.id
        for path in (url, f"{url}/comments", file):
            assert (await classroom.student.get(path)).status_code == 404
        assert (await classroom.student.delete(f"/comments/{said.json()['id']}")).status_code == 404
        assert (await who.delete(url)).status_code == 404
        assert stored(tmp_path) == []
    feed = await classroom.student.get(f"/classrooms/{classroom.id}/feed")
    assert feed.json()["items"] == []


async def test_only_who_wrote_a_comment_or_the_professor_deletes_it(
    classroom: ClassroomFixture,
) -> None:
    url = f"/submissions/{(await send(classroom, classroom.student))['id']}/comments"

    async def comment() -> str:
        said = await classroom.other_student.post(url, json={"body": "Ofensa"})
        return f"/comments/{said.json()['id']}"

    first, second = await comment(), await comment()
    # Nem o autor da solução apaga o que outra pessoa escreveu: isso é com o professor.
    for stranger in (classroom.student, classroom.outsider):
        assert (await stranger.delete(first)).status_code == 403
    assert (await classroom.other_student.delete(first)).status_code == 204
    assert (await classroom.professor.delete(second)).status_code == 204
    assert (await classroom.student.get(url)).json() == []


async def test_deleting_does_not_reveal_graphs_cropped_from_hidden_work(
    classroom: ClassroomFixture,
) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    _, exercise = await open_round(classroom)
    private = await send(classroom, ana, visibility="PRIVATE")
    sealed = await send(classroom, ana, exercise_id=exercise)
    public = await send(classroom, ana)
    # Sem dizer de qual exercício são: só o vínculo com o arquivo os escondia.
    hidden = {
        await crop(classroom, ana, private),
        await crop(classroom, helena, private),
        await crop(classroom, ana, sealed),
    }
    shared = await crop(classroom, bruno, public)
    assert await graphs(classroom, bruno) == [shared]

    for sent in (private, sealed, public):
        assert (await ana.delete(f"/submissions/{sent['id']}")).status_code == 204
    assert await graphs(classroom, bruno) == [shared]
    for graph in hidden:
        for path in (f"/graphs/{graph}", f"/graphs/{graph}/snapshot"):
            assert (await bruno.get(path)).status_code == 403
    assert {*await graphs(classroom, helena)} == hidden | {shared}
    kept = (await bruno.get(f"/graphs/{shared}")).json()
    assert (kept["source_attachment_id"], kept["private"]) == (None, False)


async def test_deleting_an_exercise_keeps_the_solutions(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    created = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "Lista 1"},
        files={"file": ("lista.pdf", PDF, "application/pdf")},
    )
    exercise = created.json()["id"]
    sent = await solve(classroom, classroom.student, exercise)
    url = f"/exercises/{exercise}"
    for stranger in (classroom.student, classroom.outsider):
        assert (await stranger.delete(url)).status_code == 403
    assert (await classroom.professor.delete(url)).status_code == 204
    assert (await classroom.student.get(url)).status_code == 404
    seen = (await classroom.other_student.get(f"/submissions/{sent['id']}")).json()
    assert (seen["exercise_id"], seen["visibility"]) == (None, "CLASS_FEED")
    assert len(stored(tmp_path)) == 1


async def test_deleting_a_problem_of_an_open_round_keeps_the_secret(
    classroom: ClassroomFixture,
) -> None:
    """O professor pode publicar o mesmo problema de novo: as soluções não podem abrir."""
    round_id, exercise = await open_round(classroom)
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    sent = await solve(classroom, ana, exercise)
    saved = await ana.post(
        f"/classrooms/{classroom.id}/graphs",
        data={"title": "Pista", "confirmed_latex": LATEX, "exercise_id": exercise},
        files={"snapshot": ("s.png", png(), "image/png")},
    )
    assert (await helena.delete(f"/exercises/{exercise}")).status_code == 204
    solution = f"/submissions/{sent['id']}"
    for allowed in (ana, helena):
        assert (await allowed.get(solution)).json()["visibility"] == "PRIVATE"
        assert await graphs(classroom, allowed) == [saved.json()["id"]]
    await close(classroom, round_id)
    assert (await bruno.get(solution)).status_code == 403
    assert await graphs(classroom, bruno) == []


async def test_leaving_a_round_opens_the_solutions(classroom: ClassroomFixture) -> None:
    """É escolha do professor, que a tela pede para confirmar."""
    _, exercise = await open_round(classroom)
    sent = await solve(classroom, classroom.student, exercise)
    solution = f"/submissions/{sent['id']}"
    assert (await classroom.other_student.get(solution)).status_code == 403
    left = await classroom.professor.patch(f"/exercises/{exercise}", json={"round_id": None})
    assert left.json()["round"] is None
    assert (await classroom.other_student.get(solution)).status_code == 200


async def test_a_file_that_cannot_be_erased_does_not_undo_the_deletion(
    app: FastAPI,
    classroom: ClassroomFixture,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sent = await send(classroom, classroom.student)

    async def fail(key: str) -> None:
        raise ConnectionError(key)

    monkeypatch.setattr(app.state.storage, "delete", fail)
    with caplog.at_level("INFO", logger="verhulst.audit"):
        url = f"/submissions/{sent['id']}"
        assert (await classroom.student.delete(url)).status_code == 204
    assert (await classroom.student.get(url)).status_code == 404
    record = json.loads(caplog.records[-1].message)
    # Com a chave, quem administra o servidor apaga o que ficou.
    assert record["event"] == "storage.delete_failed"
    assert record["key"].startswith(classroom.id)


async def test_closing_an_account_erases_what_was_only_ours(
    app: FastAPI, classroom: ClassroomFixture, tmp_path: Path
) -> None:
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    private = await send(classroom, ana, visibility="PRIVATE")
    await crop(classroom, ana, private)
    public, other = await send(classroom, ana), await send(classroom, bruno)
    for account in (ana, bruno):
        await answer_lesson(account, classroom)

    proof = {"current_password": PASSWORD}
    assert (await ana.post("/auth/me/delete", json=proof)).status_code == 204
    feed = (await helena.get(f"/classrooms/{classroom.id}/feed")).json()["items"]
    seen = [(i["id"], i["author"]["name"], i["attachments"][0]["original_filename"]) for i in feed]
    # O nome de um arquivo costuma ter o da pessoa. O dos outros não muda.
    assert seen == [
        (other["id"], "bruno", "rg.png"),
        (public["id"], "Conta excluída", "solucao.png"),
    ]
    assert await graphs(classroom, helena) == []
    # A tela do professor já não mostra quem saiu: vale o que ficou no banco.
    async with app.state.sessions() as db:
        answers = (await db.scalars(select(ActivityResponse.user_id))).all()
    assert [str(user_id) for user_id in answers] == [bruno.id]
    assert len(stored(tmp_path)) == 2
