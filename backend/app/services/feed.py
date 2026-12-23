from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import func, literal, select, tuple_, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Invalid
from app.db.models import (
    Attachment,
    Classroom,
    Comment,
    Exercise,
    Submission,
    SubmissionKind,
    User,
)
from app.services.access import visible_submissions
from app.services.attachments import attachments_by_owner

FeedFilter = Literal["all", "exercises", "files", "interactive"]


@dataclass(frozen=True, slots=True)
class FeedEntry:
    item: Exercise | Submission
    attachments: list[Attachment]
    comment_count: int


@dataclass(frozen=True, slots=True)
class FeedPage:
    entries: list[FeedEntry]
    next_cursor: str | None


def _parse_cursor(cursor: str) -> tuple[datetime, UUID]:
    try:
        moment, _, identifier = cursor.partition("_")
        parsed = datetime.fromisoformat(moment)
        if parsed.tzinfo is None:
            raise ValueError("cursor sem fuso")
        return parsed, UUID(identifier)
    except ValueError as error:
        raise Invalid("Cursor de paginação inválido.") from error


async def load_feed(
    db: AsyncSession,
    user: User,
    classroom: Classroom,
    *,
    kind: FeedFilter,
    cursor: str | None,
    limit: int,
) -> FeedPage:
    exercises = select(
        literal("E").label("source"), Exercise.id.label("id"), Exercise.created_at.label("at")
    ).where(Exercise.classroom_id == classroom.id)
    submissions = select(
        literal("S").label("source"), Submission.id.label("id"), Submission.created_at.label("at")
    ).where(visible_submissions(user, classroom))

    match kind:
        case "exercises":
            merged = exercises.subquery()
        case "interactive":
            only = Submission.kind == SubmissionKind.INTERACTIVE
            merged = submissions.where(only).subquery()
        case "files":
            only = Submission.kind != SubmissionKind.INTERACTIVE
            merged = submissions.where(only).subquery()
        case "all":
            merged = union_all(exercises, submissions).subquery()

    page = select(merged.c.source, merged.c.id, merged.c.at)
    if cursor is not None:
        moment, identifier = _parse_cursor(cursor)
        page = page.where(
            tuple_(merged.c.at, merged.c.id) < tuple_(literal(moment), literal(identifier))
        )
    page = page.order_by(merged.c.at.desc(), merged.c.id.desc()).limit(limit + 1)
    rows = (await db.execute(page)).all()
    visible = rows[:limit]

    exercise_ids = [row.id for row in visible if row.source == "E"]
    submission_ids = [row.id for row in visible if row.source == "S"]
    items: dict[UUID, Exercise | Submission] = {}
    if exercise_ids:
        found = await db.scalars(select(Exercise).where(Exercise.id.in_(exercise_ids)))
        items |= {item.id: item for item in found}
    if submission_ids:
        sent = await db.scalars(select(Submission).where(Submission.id.in_(submission_ids)))
        items |= {item.id: item for item in sent}
    attachments = await attachments_by_owner(db, items)
    counts = await comment_counts(db, submission_ids)

    entries = [
        FeedEntry(items[row.id], attachments.get(row.id, []), counts.get(row.id, 0))
        for row in visible
    ]
    last = visible[-1] if len(rows) > limit else None
    return FeedPage(entries, f"{last.at.isoformat()}_{last.id}" if last else None)


async def comment_counts(db: AsyncSession, submission_ids: list[UUID]) -> dict[UUID, int]:
    if not submission_ids:
        return {}
    query = (
        select(Comment.submission_id, func.count())
        .where(Comment.submission_id.in_(submission_ids))
        .group_by(Comment.submission_id)
    )
    return {submission_id: count for submission_id, count in await db.execute(query)}
