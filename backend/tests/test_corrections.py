"""Corrigir e substituir o que foi enviado, e a regra de uma entrega por problema."""

import asyncio
import io
import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from PIL import Image

from app.api import content
from app.services.attachments import commit_with_files
from tests.conftest import Account, ClassroomFixture
from tests.test_classroom_flow import LATEX, PDF
from tests.test_removal import crop, graphs, stored
from tests.test_rounds import close, open_round, plan, solve


def photo(width: int) -> tuple[str, tuple[str, bytes, str]]:
    """Cada página com uma largura, para conferir a ordem."""
    data = io.BytesIO()
    Image.new("RGB", (width, 10)).save(data, "PNG")
    return "file", (f"pagina-{width}.png", data.getvalue(), "image/png")


async def correct(who: Account, submission: str, files: Any = None, **data: Any) -> httpx.Response:
    response: httpx.Response = await who.http.put(
        f"/api/v1/submissions/{submission}",
        data={"kind": "PDF", "title": "Corrigida", "theory_md": "Meia-vida", **data},
        files=files,
    )
    return response


async def deliveries(classroom: ClassroomFixture, who: Account) -> list[dict[str, Any]]:
    listed = (await who.get(f"/classrooms/{classroom.id}/rounds")).json()
    result: list[dict[str, Any]] = listed["rounds"][0]["deliveries"]
    return result


# ------------------------------------------------------------------- uma entrega por problema


async def test_an_open_round_takes_one_delivery_per_problem(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    ana, helena = classroom.student, classroom.professor
    data = {"kind": "INTERACTIVE", "title": "De novo", "equation_latex": LATEX}
    path = f"/classrooms/{classroom.id}/submissions"
    first = await solve(classroom, ana, exercise)
    again = await ana.post(path, data={**data, "exercise_id": exercise})
    assert again.status_code == 409
    assert "já entregou" in again.json()["detail"]
    # Bruno entrega a dele, o que não é do problema segue livre, e o professor mostra duas.
    await solve(classroom, classroom.other_student, exercise)
    assert (await ana.post(path, data=data)).status_code == 201
    for _ in range(2):
        shown = await helena.post(path, data={**data, "exercise_id": exercise})
        assert shown.status_code == 201

    # Depois de retirar, dá para entregar outra.
    assert (await ana.delete(f"/submissions/{first['id']}")).status_code == 204
    second = await solve(classroom, ana, exercise)
    # Encerrada, uma nova versão vai para o mural e não toma o lugar da que chegou a tempo.
    await close(classroom, round_id)
    late = await ana.post(path, data={**data, "exercise_id": exercise})
    assert late.status_code == 201
    for viewer in (ana, helena, classroom.other_student):
        mine = [d for d in await deliveries(classroom, viewer) if d["author"]["name"] == "ana"]
        assert [(d["submission_id"], d["late"]) for d in mine] == [(second["id"], False)]


async def test_two_tabs_do_not_deliver_twice(
    classroom: ClassroomFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def slow_commit(*args: Any, **options: Any) -> Any:
        # Como com um arquivo grande: a outra aba consulta antes de esta terminar.
        await asyncio.sleep(0.05)
        return await commit_with_files(*args, **options)

    monkeypatch.setattr(content, "commit_with_files", slow_commit)
    _, exercise = await open_round(classroom)
    data = {"kind": "INTERACTIVE", "title": "S", "equation_latex": LATEX, "exercise_id": exercise}
    path = f"/classrooms/{classroom.id}/submissions"
    sent = await asyncio.gather(*(classroom.student.post(path, data=data) for _ in range(5)))
    assert sorted(response.status_code for response in sent) == [201, 409, 409, 409, 409]


async def test_old_repeated_deliveries_count_as_the_last_one(classroom: ClassroomFixture) -> None:
    """Antes desta regra, ou se o problema entra na rodada depois, pode haver mais de uma."""
    round_id, exercise = await open_round(classroom)
    helena, ana = classroom.professor, classroom.student
    await helena.patch(f"/exercises/{exercise}", json={"round_id": None})
    await solve(classroom, ana, exercise)
    last = await solve(classroom, ana, exercise)
    await helena.patch(f"/exercises/{exercise}", json={"round_id": round_id})
    assert [d["submission_id"] for d in await deliveries(classroom, helena)] == [last["id"]]


# ---------------------------------------------------------------------------------- corrigir


async def test_a_correction_takes_the_place_of_the_delivery(
    classroom: ClassroomFixture, tmp_path: Path
) -> None:
    _, exercise = await open_round(classroom)
    ana, bruno, helena = classroom.student, classroom.other_student, classroom.professor
    sent = await solve(classroom, ana, exercise)
    old_file = f"/attachments/{sent['attachments'][0]['id']}/file"
    await helena.post(f"/submissions/{sent['id']}/comments", json={"body": "Falta a constante"})
    anchored = await crop(classroom, ana, sent)
    for stranger in (bruno, helena, classroom.outsider):
        assert (await correct(stranger, sent["id"])).status_code == 403

    fixed = await correct(ana, sent["id"], [photo(10), photo(20)], kind="IMAGE")
    assert fixed.status_code == 200, fixed.text
    body = fixed.json()
    assert (body["id"], body["title"], body["kind"]) == (sent["id"], "Corrigida", "IMAGE")
    assert body["edited_at"] > body["created_at"]
    assert body["sealed_until"] is not None
    # O comentário do professor, que motivou a correção, continua.
    assert body["comment_count"] == 1
    assert (await ana.get(old_file)).status_code == 404
    assert len(stored(tmp_path)) == 3
    assert await graphs(classroom, bruno) == []
    assert await graphs(classroom, ana) == [anchored]
    [delivery] = await deliveries(classroom, helena)
    assert delivery["delivered_at"] == body["edited_at"]
    assert (delivery["late"], delivery["from_studio"]) == (False, False)


async def test_without_a_new_file_the_current_ones_stay(classroom: ClassroomFixture) -> None:
    ana = classroom.student
    created = await ana.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": "IMAGE", "title": "Caderno", "visibility": "PRIVATE"},
        files=[photo(30), photo(10), photo(20)],
    )
    sent = created.json()
    names = ["pagina-30.png", "pagina-10.png", "pagina-20.png"]
    assert [a["original_filename"] for a in sent["attachments"]] == names
    fixed = (await correct(ana, sent["id"], kind="IMAGE", visibility="CLASS_FEED")).json()
    assert fixed["attachments"] == sent["attachments"]
    assert (fixed["title"], fixed["visibility"]) == ("Corrigida", "CLASS_FEED")
    # Mudar de formato exige o arquivo novo, e o do Estúdio não leva arquivo.
    assert (await correct(ana, sent["id"], kind="PDF")).status_code == 422
    studio = await correct(ana, sent["id"], kind="INTERACTIVE", equation_latex=LATEX)
    assert (studio.status_code, studio.json()["attachments"]) == (200, [])


async def test_a_delivery_does_not_change_after_the_deadline(classroom: ClassroomFixture) -> None:
    round_id, exercise = await open_round(classroom)
    ana, helena = classroom.student, classroom.professor
    sent = await solve(classroom, ana, exercise)
    model = await solve(classroom, helena, exercise)
    assert sent["locked"] is False
    await close(classroom, round_id)
    seen = (await ana.get(f"/submissions/{sent['id']}")).json()
    assert (seen["locked"], seen["edited_at"]) == (True, None)
    refused = await correct(ana, sent["id"])
    assert (refused.status_code, "prazo terminou" in refused.json()["detail"]) == (409, True)
    # A solução do professor não é entrega.
    assert (await correct(helena, model["id"])).status_code == 200
    # Se o professor reabre a rodada, ela volta a aceitar a correção.
    await helena.http.put(f"/api/v1/rounds/{round_id}", json=plan())
    assert (await correct(ana, sent["id"])).status_code == 200


# ------------------------------------------------------------------------------ várias fotos


@pytest.mark.parametrize(
    ("kind", "files", "detail"),
    [
        ("IMAGE", [photo(10)] * 11, "até 10 fotos"),
        ("PDF", [("file", ("a.pdf", PDF, "application/pdf"))] * 2, "um PDF por vez"),
        ("IMAGE", [photo(10), ("file", ("a.pdf", PDF, "application/pdf"))], "não corresponde"),
        ("INTERACTIVE", [photo(10)], "não aceita arquivo"),
    ],
)
async def test_rejects_wrong_sets_of_files(
    classroom: ClassroomFixture, kind: str, files: Any, detail: str, tmp_path: Path
) -> None:
    data = {"kind": kind, "title": "X", "equation_latex": LATEX}
    path = f"/classrooms/{classroom.id}/submissions"
    refused = await classroom.student.post(path, data=data, files=files)
    assert refused.status_code == 422
    assert detail in json.loads(refused.text)["detail"]
    assert stored(tmp_path) == []
