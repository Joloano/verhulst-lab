"""Rodadas: problemas com prazo, resolvidos em sigilo e apresentados depois."""

from collections.abc import Iterable
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, Db
from app.api.schemas import (
    AuthorOut,
    DeliveryOut,
    RoundIn,
    RoundOut,
    RoundRef,
    RoundsOut,
    RoundUpdate,
    exercise_out,
)
from app.core.errors import Conflict, Invalid, NotFound
from app.db.models import Exercise, Round, Submission, User
from app.services.access import member_classroom, owned_classroom, visible_submissions
from app.services.accounts import list_students
from app.services.attachments import attachments_by_owner

router = APIRouter(tags=["rounds"])


@router.get("/classrooms/{classroom_id}/rounds")
async def index(classroom_id: UUID, user: CurrentUser, db: Db) -> RoundsOut:
    classroom = await member_classroom(db, user, classroom_id)
    rounds = (
        await db.scalars(
            select(Round)
            .where(Round.classroom_id == classroom_id)
            .order_by(Round.created_at, Round.id)
        )
    ).all()
    exercises = (
        await db.scalars(
            select(Exercise)
            .where(Exercise.classroom_id == classroom_id, Exercise.round_id.is_not(None))
            .order_by(Exercise.created_at, Exercise.id)
        )
    ).all()
    submissions = (
        await db.scalars(
            select(Submission)
            .where(
                visible_submissions(user, classroom),
                Submission.exercise_id.in_([exercise.id for exercise in exercises]),
            )
            .order_by(func.lower(User.name), Submission.created_at)
            .join(User, User.id == Submission.author_id)
        )
    ).all()
    attachments = await attachments_by_owner(db, [exercise.id for exercise in exercises])
    is_professor = classroom.professor_id == user.id
    students = await list_students(db, classroom, "") if is_professor else []
    return RoundsOut(
        rounds=[
            RoundOut(
                **RoundRef.model_validate(item).model_dump(),
                focus=item.focus,
                meeting_at=item.meeting_at,
                meeting_place=item.meeting_place,
                exercises=[
                    exercise_out(e, attachments.get(e.id, []), user)
                    for e in exercises
                    if e.round_id == item.id
                ],
                deliveries=[
                    _delivery(s, item) for s in _valid(s for s in submissions if s.round is item)
                ],
            )
            for item in rounds
        ],
        students=[AuthorOut.model_validate(student) for student in students],
    )


def _valid(submissions: Iterable[Submission]) -> list[Submission]:
    """Uma por aluno em cada problema: a última dentro do prazo ou, sem nenhuma, a última.

    Uma versão publicada depois do prazo, quando as soluções dos colegas já abriram, não toma o
    lugar da que foi entregue a tempo.
    """
    chosen: dict[tuple[UUID, UUID | None], Submission] = {}
    for submission in submissions:
        key = (submission.author_id, submission.exercise_id)
        if key not in chosen or _rank(submission) > _rank(chosen[key]):
            chosen[key] = submission
    return list(chosen.values())


def _rank(submission: Submission) -> tuple[bool, datetime]:
    assert submission.round is not None  # noqa: S101
    return submission.delivered_at <= submission.round.deadline, submission.delivered_at


def _delivery(submission: Submission, item: Round) -> DeliveryOut:
    assert submission.exercise_id is not None  # noqa: S101
    return DeliveryOut(
        submission_id=submission.id,
        exercise_id=submission.exercise_id,
        author=AuthorOut.model_validate(submission.author),
        title=submission.title,
        kind=submission.kind,
        from_studio=submission.equation_latex is not None or "field" in submission.params_json,
        delivered_at=submission.delivered_at,
        late=submission.delivered_at > item.deadline,
    )


@router.post("/classrooms/{classroom_id}/rounds", status_code=201)
async def create(classroom_id: UUID, payload: RoundIn, user: CurrentUser, db: Db) -> RoundRef:
    await owned_classroom(db, user, classroom_id)
    if payload.deadline <= datetime.now(UTC):
        raise Invalid("O prazo precisa ser uma data futura.")
    item = Round(classroom_id=classroom_id, **payload.model_dump())
    db.add(item)
    await db.commit()
    return RoundRef.model_validate(item)


async def _owned(db: AsyncSession, user: User, round_id: UUID) -> Round:
    item = await db.get(Round, round_id)
    if item is None:
        raise NotFound("Rodada não encontrada.")
    await owned_classroom(db, user, item.classroom_id)
    return item


@router.put("/rounds/{round_id}")
async def update(round_id: UUID, payload: RoundUpdate, user: CurrentUser, db: Db) -> RoundRef:
    """Encerrar abre as soluções, e o que alguém viu não volta a ser segredo: só com `closes`."""
    item = await _owned(db, user, round_id)
    now = datetime.now(UTC)
    if item.is_open and payload.deadline <= now and not payload.closes:
        raise Conflict("Este prazo já passou: com ele, a rodada encerra, e as soluções abrem.")
    for field, value in payload.model_dump(exclude={"closes"}).items():
        setattr(item, field, value)
    if payload.closes:
        # Vale o relógio do servidor: o de quem encerra pode estar adiantado.
        item.deadline = min(payload.deadline, now)
    await db.commit()
    return RoundRef.model_validate(item)


@router.delete("/rounds/{round_id}", status_code=204)
async def delete(round_id: UUID, user: CurrentUser, db: Db) -> None:
    """Os problemas e as soluções continuam no mural, sem prazo."""
    await db.delete(await _owned(db, user, round_id))
    await db.commit()
