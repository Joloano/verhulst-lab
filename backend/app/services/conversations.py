"""Dúvidas: uma conversa particular por aluno, em cada turma."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import Select, func, literal, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFound
from app.db.models import Classroom, ClassroomMember, Message, User

PAGE = 50
# Uma mensagem pode terminar de ser gravada depois da consulta, com um horário anterior a ela.
# Repetir os últimos segundos não duplica nada: quem recebe junta pelo id.
OVERLAP = timedelta(seconds=5)


@dataclass
class ConversationSummary:
    student: User
    unread: int
    last_at: datetime | None
    # A última palavra foi do aluno: falta o professor responder.
    awaiting_reply: bool


async def summarize(
    db: AsyncSession, user: User, classroom: Classroom
) -> list[ConversationSummary]:
    """Todas as conversas da turma, para o professor; só a própria, para o aluno."""
    people = (
        select(User)
        .join(ClassroomMember, ClassroomMember.user_id == User.id)
        .where(ClassroomMember.classroom_id == classroom.id, User.id != classroom.professor_id)
        .order_by(func.lower(User.name), User.id)
    )
    totals = (
        select(
            Message.student_id,
            func.count().filter(Message.read_at.is_(None), Message.author_id != user.id),
        )
        .where(Message.classroom_id == classroom.id)
        .group_by(Message.student_id)
    )
    latest = (
        select(Message.student_id, Message.created_at, Message.author_id)
        .ext(distinct_on(Message.student_id))
        .where(Message.classroom_id == classroom.id)
        .order_by(Message.student_id, Message.created_at.desc())
    )
    if user.id != classroom.professor_id:
        people = people.where(User.id == user.id)
        totals = totals.where(Message.student_id == user.id)
        latest = latest.where(Message.student_id == user.id)
    unread = {student_id: count for student_id, count in await db.execute(totals)}
    last = {row[0]: (row[1], row[2]) for row in await db.execute(latest)}
    summaries = []
    for student in await db.scalars(people):
        last_at, author_id = last.get(student.id, (None, None))
        summaries.append(
            ConversationSummary(
                student, unread.get(student.id, 0), last_at, author_id == student.id
            )
        )
    return summaries


@dataclass
class Messages:
    items: Sequence[Message]
    has_earlier: bool
    # Relógio do banco, que também data as mensagens e as leituras.
    as_of: datetime


def _conversation(classroom_id: UUID, student_id: UUID) -> Select[Message]:
    return select(Message).where(
        Message.classroom_id == classroom_id, Message.student_id == student_id
    )


async def load_page(
    db: AsyncSession, classroom_id: UUID, student_id: UUID, before: UUID | None
) -> Messages:
    """As mensagens mais recentes ou, com `before`, as que vieram logo antes daquela."""
    as_of = (await db.execute(select(func.clock_timestamp()))).scalar_one()
    query = _conversation(classroom_id, student_id)
    if before is not None:
        anchor = await db.scalar(query.where(Message.id == before))
        if anchor is None:
            raise NotFound("Mensagem não encontrada.")
        query = query.where(
            tuple_(Message.created_at, Message.id)
            < tuple_(literal(anchor.created_at), literal(anchor.id))
        )
    latest = query.order_by(Message.created_at.desc(), Message.id.desc()).limit(PAGE + 1)
    found = (await db.scalars(latest)).all()
    return Messages(found[:PAGE][::-1], len(found) > PAGE, as_of)


async def load_changes(
    db: AsyncSession, classroom_id: UUID, student_id: UUID, since: datetime
) -> Messages:
    """Só as mensagens escritas ou lidas desde a consulta anterior."""
    as_of = (await db.execute(select(func.clock_timestamp()))).scalar_one()
    moment = literal(since) - OVERLAP
    query = (
        _conversation(classroom_id, student_id)
        .where(or_(Message.created_at > moment, Message.read_at > moment))
        .order_by(Message.created_at, Message.id)
    )
    return Messages((await db.scalars(query)).all(), has_earlier=False, as_of=as_of)


async def mark_read(db: AsyncSession, reader: User, classroom_id: UUID, student_id: UUID) -> None:
    await db.execute(
        update(Message)
        .where(
            Message.classroom_id == classroom_id,
            Message.student_id == student_id,
            Message.author_id != reader.id,
            Message.read_at.is_(None),
        )
        .values(read_at=func.clock_timestamp())
    )
    await db.commit()
