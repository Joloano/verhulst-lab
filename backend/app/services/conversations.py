"""Dúvidas: uma conversa particular por aluno, em cada turma."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Classroom, ClassroomMember, Message, User

HISTORY = 200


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


async def load_messages(
    db: AsyncSession, classroom_id: UUID, student_id: UUID
) -> Sequence[Message]:
    query = (
        select(Message)
        .where(Message.classroom_id == classroom_id, Message.student_id == student_id)
        .order_by(Message.created_at.desc())
        .limit(HISTORY)
    )
    return list(reversed((await db.scalars(query)).all()))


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
