"""Aulas guiadas: ritmo da turma em cada percurso, respostas dos alunos e devolutivas do professor.

O conteúdo e a conferência das respostas ficam no cliente (`frontend/src/learn/`), porque as
atividades são formativas: servem para orientar a aula, não para dar nota.
"""

import json
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import CurrentUser, Db
from app.api.schemas import MAX_JSON_LENGTH, Out
from app.core.errors import Forbidden, Invalid, NotFound
from app.db.models import ActivityResponse, ClassroomMember, LessonPath, User
from app.services.access import member_classroom, owned_classroom

router = APIRouter(prefix="/classrooms/{classroom_id}/lessons", tags=["lessons"])

MAX_LESSONS = 20
MAX_WRONG_ANSWERS = 20

Lesson = Annotated[int, Path(ge=1, le=MAX_LESSONS)]
Step = Annotated[str, Path(pattern=r"^[a-z0-9-]{1,40}$")]


class ReleaseIn(BaseModel):
    path: LessonPath
    released: int = Field(ge=0, le=MAX_LESSONS)


class AnswerIn(BaseModel):
    answer: Any
    # `None` em respostas abertas e previsões, que não têm certo ou errado.
    correct: bool | None
    # Encerra a etapa: acertou, respondeu uma questão aberta ou pediu a explicação.
    finished: bool
    hints_used: int = Field(ge=0, le=10)
    # Texto curto da tentativa, para o professor reconhecer os erros comuns.
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""


class FeedbackIn(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class ResponseOut(Out):
    path: LessonPath
    lesson: int
    step: str
    answer: Any
    solved: bool
    finished: bool
    first_try: bool
    attempts: int
    hints_used: int
    feedback: str | None


class StudentResponseOut(ResponseOut):
    user_id: UUID
    wrong_answers: list[str]


class LessonsOut(BaseModel):
    # Quantas aulas de cada percurso estão abertas; o que não aparece está fechado.
    released: dict[LessonPath, int]
    responses: list[ResponseOut]


class StudentName(Out):
    id: UUID
    name: str


class OverviewOut(BaseModel):
    students: list[StudentName]
    responses: list[StudentResponseOut]


@router.get("")
async def my_lessons(classroom_id: UUID, user: CurrentUser, db: Db) -> LessonsOut:
    classroom = await member_classroom(db, user, classroom_id)
    # A última é a mais recente: a tela abre no percurso dela.
    query = (
        select(ActivityResponse)
        .where(ActivityResponse.classroom_id == classroom_id, ActivityResponse.user_id == user.id)
        .order_by(ActivityResponse.updated_at)
    )
    responses = [ResponseOut.model_validate(r) for r in await db.scalars(query)]
    return LessonsOut.model_validate(
        {"released": classroom.released_lessons, "responses": responses}
    )


@router.put("/release")
async def release(classroom_id: UUID, payload: ReleaseIn, user: CurrentUser, db: Db) -> ReleaseIn:
    classroom = await owned_classroom(db, user, classroom_id)
    # Dois percursos liberados ao mesmo tempo não podem apagar um ao outro.
    await db.refresh(classroom, ["released_lessons"], with_for_update=True)
    classroom.released_lessons = {**classroom.released_lessons, payload.path: payload.released}
    await db.commit()
    return payload


@router.get("/{path}/overview")
async def overview(classroom_id: UUID, path: LessonPath, user: CurrentUser, db: Db) -> OverviewOut:
    await owned_classroom(db, user, classroom_id)
    members = select(ClassroomMember.user_id).where(
        ClassroomMember.classroom_id == classroom_id, ClassroomMember.user_id != user.id
    )
    students = await db.scalars(select(User).where(User.id.in_(members)).order_by(User.name))
    responses = await db.scalars(
        select(ActivityResponse)
        .where(
            ActivityResponse.classroom_id == classroom_id,
            ActivityResponse.path == path,
            ActivityResponse.user_id.in_(members),
        )
        .order_by(ActivityResponse.updated_at)
    )
    return OverviewOut(
        students=[StudentName.model_validate(s) for s in students],
        responses=[StudentResponseOut.model_validate(r) for r in responses],
    )


@router.put("/{path}/{lesson}/{step}")
async def answer(
    classroom_id: UUID,
    path: LessonPath,
    lesson: Lesson,
    step: Step,
    payload: AnswerIn,
    user: CurrentUser,
    db: Db,
) -> ResponseOut:
    classroom = await member_classroom(db, user, classroom_id)
    if classroom.professor_id == user.id:
        raise Forbidden("As respostas do professor não são registradas.")
    if lesson > classroom.released_lessons.get(path, 0):
        raise Forbidden("O professor ainda não liberou esta aula.")
    if len(json.dumps(payload.answer)) > MAX_JSON_LENGTH:
        raise Invalid("Resposta longa demais.")

    key = {
        "classroom_id": classroom_id,
        "user_id": user.id,
        "path": path,
        "lesson": lesson,
        "step": step,
    }
    blank: dict[str, Any] = {
        "answer": None,
        "solved": False,
        "finished": False,
        "first_try": False,
        "attempts": 0,
        "hints_used": 0,
        "wrong_answers": [],
    }
    # Garante a linha e a bloqueia: dois cliques seguidos contam como duas tentativas.
    await db.execute(insert(ActivityResponse).values(**key, **blank).on_conflict_do_nothing())
    response = await db.get_one(ActivityResponse, tuple(key.values()), with_for_update=True)

    # Resolver é definitivo: rever a etapa depois não piora o registro.
    if payload.correct is not None and not response.solved:
        response.attempts += 1
        response.solved = payload.correct
        response.first_try = payload.correct and response.attempts == 1
        if not payload.correct and payload.label:
            recent = [*response.wrong_answers, payload.label]
            response.wrong_answers = recent[-MAX_WRONG_ANSWERS:]
    response.answer = payload.answer
    response.finished = response.finished or payload.finished
    response.hints_used = max(response.hints_used, payload.hints_used)
    response.updated_at = datetime.now(UTC)
    await db.commit()
    return ResponseOut.model_validate(response)


@router.put("/{path}/{lesson}/{step}/feedback/{student_id}")
async def give_feedback(
    classroom_id: UUID,
    path: LessonPath,
    lesson: Lesson,
    step: Step,
    student_id: UUID,
    payload: FeedbackIn,
    user: CurrentUser,
    db: Db,
) -> ResponseOut:
    await owned_classroom(db, user, classroom_id)
    response = await db.get(ActivityResponse, (classroom_id, student_id, path, lesson, step))
    if response is None:
        raise NotFound("Este aluno ainda não respondeu.")
    response.feedback = payload.body or None
    await db.commit()
    return ResponseOut.model_validate(response)
