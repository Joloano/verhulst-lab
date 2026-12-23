import io
import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.core.config import Settings
from app.db.models import Attachment, Exercise, SavedGraph, Submission, User
from scripts.seed_demo import DEMO_PASSWORD, build_exercise_sheet, seed
from tests.conftest import Account, ClassroomFixture, Register, alembic_config

LATEX = r"\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)"
PDF = build_exercise_sheet()


def png(size: tuple[int, int] = (8, 8)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, "PNG")
    return buffer.getvalue()


# ----------------------------------------------------------------------------- autenticação


async def test_auth_lifecycle(client: AsyncClient) -> None:
    account = {
        "name": "Ana",
        "registration": "2026-001",
        "email": "Ana@Example.com",
        "password": "senha-segura",
    }
    created = await client.post("/api/v1/auth/register", json={**account, "role": "STUDENT"})
    assert created.status_code == 201
    repeated = await client.post("/api/v1/auth/register", json={**account, "role": "STUDENT"})
    assert repeated.status_code == 409

    login = {"login": "ana@example.com", "password": "senha-segura"}
    tokens = (await client.post("/api/v1/auth/login", json=login)).json()
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    me = (await client.get("/api/v1/auth/me", headers=headers)).json()
    assert me["email"] == "ana@example.com"
    assert "password_hash" not in me

    assert "refresh_token" not in tokens
    assert (await client.post("/api/v1/auth/refresh")).status_code == 200


async def test_login_fails_uniformly_and_is_rate_limited(
    client: AsyncClient, register: Register
) -> None:
    await register("ana", "STUDENT")
    wrong = {"login": "ana@example.com", "password": "errada"}
    missing = {"login": "ninguem@example.com", "password": "errada"}
    first = await client.post("/api/v1/auth/login", json=wrong)
    second = await client.post("/api/v1/auth/login", json=missing)
    assert first.status_code == second.status_code == 401
    assert first.json() == second.json()
    codes = [(await client.post("/api/v1/auth/login", json=wrong)).status_code for _ in range(10)]
    assert codes[-1] == 429


def test_production_requires_a_real_secret() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(env="prod", ocr_provider="local_onnx", email_backend="none")


# ----------------------------------------------------------------------------------- turmas


async def test_classroom_permissions(classroom: ClassroomFixture) -> None:
    assert re.fullmatch(r"EDO-[2-9A-HJKMNP-Z]{4}", classroom.invite_code)
    denied = await classroom.student.post("/classrooms", json={"title": "Minha turma"})
    assert denied.status_code == 403
    assert (await classroom.outsider.get(f"/classrooms/{classroom.id}")).status_code == 403
    assert (await classroom.outsider.get(f"/classrooms/{classroom.id}/feed")).status_code == 403
    assert len((await classroom.student.get("/classrooms")).json()) == 1
    assert (await classroom.outsider.get("/classrooms")).json() == []


async def test_rotating_the_invite_invalidates_the_old_code(classroom: ClassroomFixture) -> None:
    path = f"/classrooms/{classroom.id}/invite-code"
    assert (await classroom.student.post(path)).status_code == 403
    new_code = (await classroom.professor.post(path)).json()["invite_code"]
    old = await classroom.outsider.post(
        "/classrooms/join", json={"invite_code": classroom.invite_code}
    )
    assert old.status_code == 404
    joined = await classroom.outsider.post(
        "/classrooms/join", json={"invite_code": f" {new_code.lower()} "}
    )
    assert joined.status_code == 200


# ------------------------------------------------------------------------ exercícios e mural


async def test_full_flow_from_exercise_to_comment(classroom: ClassroomFixture) -> None:
    created = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={
            "title": "Lista 1",
            "statement_md": "Resolva $P'$.",
            "canonical_latex": LATEX,
            "default_params": '{"values": {"r": 0.7}}',
        },
        files={"file": ("../lista ç.pdf", PDF, "text/plain")},
    )
    assert created.status_code == 201, created.text
    exercise = created.json()
    [attachment] = exercise["attachments"]
    assert attachment["original_filename"] == "lista ç.pdf"
    assert attachment["mime_type"] == "application/pdf"
    assert attachment["page_count"] == 2
    assert exercise["default_params"] == {"values": {"r": 0.7}}

    file = await classroom.student.get(f"/attachments/{attachment['id']}/file")
    assert file.content == PDF
    assert file.headers["x-content-type-options"] == "nosniff"
    denied = await classroom.outsider.get(f"/attachments/{attachment['id']}/file")
    assert denied.status_code == 403

    sent = await classroom.student.post(
        f"/classrooms/{classroom.id}/submissions",
        data={
            "kind": "INTERACTIVE",
            "title": "Minha solução",
            "equation_latex": LATEX,
            "exercise_id": exercise["id"],
        },
    )
    assert sent.status_code == 201, sent.text
    comments = f"/submissions/{sent.json()['id']}/comments"
    assert (await classroom.professor.post(comments, json={"body": "Muito bom"})).status_code == 201
    assert (await classroom.outsider.post(comments, json={"body": "oi"})).status_code == 403
    assert [c["body"] for c in (await classroom.student.get(comments)).json()] == ["Muito bom"]

    feed = (await classroom.professor.get(f"/classrooms/{classroom.id}/feed")).json()
    assert [item["type"] for item in feed["items"]] == ["SUBMISSION", "EXERCISE"]
    assert feed["items"][0]["comment_count"] == 1
    assert feed["next_cursor"] is None


async def test_only_the_owner_manages_exercises(
    classroom: ClassroomFixture, register: Register
) -> None:
    path = f"/classrooms/{classroom.id}/exercises"
    guest = await register("guest", "PROFESSOR")
    await guest.post("/classrooms/join", json={"invite_code": classroom.invite_code})
    for account in (classroom.student, classroom.outsider, guest):
        assert (await account.post(path, data={"title": "X"})).status_code == 403

    data = {"title": "X", "canonical_latex": LATEX}
    exercise = (await classroom.professor.post(path, data=data)).json()
    url = f"/exercises/{exercise['id']}"
    assert (await classroom.student.patch(url, json={"title": "Y"})).status_code == 403
    edited = (await classroom.professor.patch(url, json={"title": "Y"})).json()
    assert (edited["title"], edited["canonical_latex"]) == ("Y", LATEX)
    cleared = await classroom.professor.patch(url, json={"canonical_latex": None})
    assert cleared.json()["canonical_latex"] is None
    assert (await classroom.outsider.get(url)).status_code == 403


async def test_students_only_get_the_model_when_the_professor_shares_it(
    classroom: ClassroomFixture,
) -> None:
    """Sem a equação, os valores do modelo também não saem do servidor."""
    params = {"values": {"r": 0.7}, "y0": 12, "dt": 0.25, "tMax": 30}
    data = {"title": "Lago", "canonical_latex": LATEX, "default_params": json.dumps(params)}
    path = f"/classrooms/{classroom.id}"
    round_id = (
        await classroom.professor.post(
            f"{path}/rounds",
            json={"title": "R", "deadline": (datetime.now(UTC) + timedelta(days=1)).isoformat()},
        )
    ).json()["id"]
    created = await classroom.professor.post(
        f"{path}/exercises", data={**data, "round_id": round_id}
    )
    url = f"/exercises/{created.json()['id']}"

    async def seen(who: Account) -> list[dict[str, Any]]:
        feed = (await who.get(f"{path}/feed")).json()["items"]
        rounds = (await who.get(f"{path}/rounds")).json()["rounds"]
        return [(await who.get(url)).json(), feed[0], rounds[0]["exercises"][0]]

    for exercise in [created.json(), *await seen(classroom.professor)]:
        assert exercise["model_hidden"] is True
        assert (exercise["canonical_latex"], exercise["default_params"]) == (LATEX, params)
    for exercise in await seen(classroom.student):
        assert exercise["model_hidden"] is True
        assert exercise["canonical_latex"] is None
        assert exercise["default_params"] == {"dt": 0.25, "tMax": 30}

    assert (await classroom.professor.patch(url, json={"shares_model": True})).status_code == 200
    for exercise in await seen(classroom.student):
        assert exercise["model_hidden"] is False
        assert (exercise["canonical_latex"], exercise["default_params"]) == (LATEX, params)

    # Apagar a equação não deixa os valores para trás, e não há o que esconder.
    await classroom.professor.patch(url, json={"canonical_latex": None})
    for exercise in await seen(classroom.student):
        assert exercise["model_hidden"] is False
        assert exercise["default_params"] == {"dt": 0.25, "tMax": 30}


async def test_heat_and_string_studies_reach_the_class(classroom: ClassroomFixture) -> None:
    study = {"field": {"model": "heat", "length": 40}}
    created = await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "Barra", "default_params": json.dumps(study)},
    )
    exercise = (await classroom.student.get(f"/exercises/{created.json()['id']}")).json()
    assert (exercise["default_params"], exercise["model_hidden"]) == (study, False)


async def test_private_submission_is_hidden_with_its_file_and_comments(
    classroom: ClassroomFixture,
) -> None:
    sent = await classroom.student.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": "IMAGE", "title": "Rascunho", "visibility": "PRIVATE"},
        files={"file": ("foto.png", png(), "image/png")},
    )
    submission = sent.json()
    file = f"/attachments/{submission['attachments'][0]['id']}/file"
    comments = f"/submissions/{submission['id']}/comments"
    feed = f"/classrooms/{classroom.id}/feed"
    for account, status, count in (
        (classroom.student, 200, 1),
        (classroom.professor, 200, 1),
        (classroom.other_student, 403, 0),
    ):
        assert (await account.get(file)).status_code == status
        assert (await account.get(comments)).status_code == status
        assert len((await account.get(feed)).json()["items"]) == count


async def test_feed_filters_and_pagination(classroom: ClassroomFixture) -> None:
    for i in range(3):
        await classroom.professor.post(
            f"/classrooms/{classroom.id}/exercises", data={"title": f"E{i}"}
        )
    path = f"/classrooms/{classroom.id}/submissions"
    data = {"kind": "INTERACTIVE", "title": "I", "equation_latex": LATEX}
    await classroom.student.post(path, data=data)
    photo = {"file": ("f.png", png(), "image/png")}
    await classroom.student.post(path, data={"kind": "IMAGE", "title": "F"}, files=photo)

    async def titles(**params: object) -> tuple[list[str], str | None]:
        path = f"/classrooms/{classroom.id}/feed"
        page = (await classroom.student.get(path, params=params)).json()
        return [item["title"] for item in page["items"]], page["next_cursor"]

    first, cursor = await titles(limit=2)
    second, cursor = await titles(limit=2, cursor=cursor)
    third, end = await titles(limit=2, cursor=cursor)
    assert first + second + third == ["F", "I", "E2", "E1", "E0"]
    assert end is None
    assert (await titles(kind="exercises"))[0] == ["E2", "E1", "E0"]
    assert (await titles(kind="files"))[0] == ["F"]
    assert (await titles(kind="interactive"))[0] == ["I"]
    bad = await classroom.student.get(f"/classrooms/{classroom.id}/feed", params={"cursor": "x"})
    assert bad.status_code == 422


async def test_exercise_from_another_classroom_is_rejected(classroom: ClassroomFixture) -> None:
    other = (await classroom.professor.post("/classrooms", json={"title": "Outra"})).json()
    exercise = await classroom.professor.post(
        f"/classrooms/{other['id']}/exercises", data={"title": "Secreto"}
    )
    data = {
        "kind": "INTERACTIVE",
        "title": "X",
        "equation_latex": LATEX,
        "exercise_id": exercise.json()["id"],
    }
    response = await classroom.student.post(f"/classrooms/{classroom.id}/submissions", data=data)
    assert response.status_code == 404


# ----------------------------------------------------------------------------------- upload


@pytest.mark.parametrize(
    ("kind", "content", "status"),
    [
        ("PDF", b"<html><script>alert(1)</script>", 422),
        ("PDF", b"%PDF-1.7 lixo", 422),
        ("IMAGE", b"\x89PNG\r\n\x1a\n corrompido", 422),
        ("IMAGE", PDF, 422),
        ("PDF", b"%PDF-" + b"0" * (1024 * 1024 + 1), 413),
        ("PDF", None, 422),
    ],
)
async def test_rejects_invalid_files(
    classroom: ClassroomFixture, kind: str, content: bytes | None, status: int, tmp_path: Path
) -> None:
    response = await classroom.student.post(
        f"/classrooms/{classroom.id}/submissions",
        data={"kind": kind, "title": "X"},
        files={"file": ("a.pdf", content, "application/pdf")} if content else None,
    )
    assert response.status_code == status, response.text
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == []


@pytest.mark.parametrize("params", ["[1]", "{", '{"a": NaN}', '{"a":"' + "x" * 10_001 + '"}'])
async def test_rejects_invalid_params(classroom: ClassroomFixture, params: str) -> None:
    data = {"kind": "INTERACTIVE", "title": "X", "equation_latex": LATEX, "params_json": params}
    response = await classroom.student.post(f"/classrooms/{classroom.id}/submissions", data=data)
    assert response.status_code == 422


# ------------------------------------------------------------------------- banco e migrações


@pytest.mark.parametrize(
    "rect",
    [
        None,
        {"x": 0.1, "y": 0.1, "w": 0.2},
        {"x": 0.9, "y": 0.1, "w": 0.2, "h": 0.1},
        {"x": 120, "y": 40, "w": 300, "h": 80},
        {"x": 0.1, "y": 0.1, "w": 0, "h": 0.1},
    ],
)
async def test_database_rejects_unnormalized_crop_rect(
    app: FastAPI, classroom: ClassroomFixture, rect: dict[str, float] | None
) -> None:
    await classroom.professor.post(
        f"/classrooms/{classroom.id}/exercises",
        data={"title": "X"},
        files={"file": ("a.png", png(), "image/png")},
    )
    async with app.state.sessions() as db:
        attachment = (await db.scalars(select(Attachment))).one()
        user = await db.get(User, classroom.professor.id)
        db.add(
            SavedGraph(
                classroom_id=attachment.classroom_id,
                author=user,
                source_attachment_id=attachment.id,
                source_page_number=1,
                crop_rect=rect,
                confirmed_latex=LATEX,
                equation_type="ODE_1ST",
                rhs_expression="r * P",
                params_json={},
                view_config_json={},
                snapshot_storage_key="x",
                title="X",
            )
        )
        with pytest.raises(IntegrityError, match="crop_rect_normalized"):
            await db.commit()


def test_migrations_match_models_and_are_reversible(database_url: str) -> None:
    config = alembic_config()
    command.check(config)
    command.downgrade(config, "base")
    command.upgrade(config, "head")


async def test_seed_is_idempotent_and_usable(app: FastAPI, client: AsyncClient) -> None:
    async with app.state.sessions() as db:
        assert await seed(db, app.state.storage) is not None
        assert await seed(db, app.state.storage) is None
        assert await db.scalar(select(func.count()).select_from(User)) == 3
        assert await db.scalar(select(func.count()).select_from(Exercise)) == 3
        assert await db.scalar(select(func.count()).select_from(Submission)) == 1
        assert (await db.scalars(select(Attachment))).one().page_count == 2
    login = {"login": "ana@demo.example.com", "password": DEMO_PASSWORD}
    assert (await client.post("/api/v1/auth/login", json=login)).status_code == 200


async def test_heat_and_string_studies_need_no_ordinary_equation(
    classroom: ClassroomFixture,
) -> None:
    path = f"/classrooms/{classroom.id}/submissions"
    data = {"kind": "INTERACTIVE", "title": "Barra"}
    study = {**data, "params_json": '{"field": {"model": "heat"}}'}
    assert (await classroom.student.post(path, data=study)).status_code == 201
    for params in ("{}", '{"field": 1}'):
        refused = await classroom.student.post(path, data={**data, "params_json": params})
        assert refused.status_code == 422
