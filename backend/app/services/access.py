"""Regras de acesso por turma. Toda leitura ou escrita de conteúdo passa por aqui."""

from uuid import UUID

from sqlalchemy import ColumnElement, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Forbidden, NotFound
from app.db.models import (
    Attachment,
    Classroom,
    ClassroomMember,
    Exercise,
    OwnerType,
    Submission,
    User,
    Visibility,
)


async def member_classroom(db: AsyncSession, user: User, classroom_id: UUID) -> Classroom:
    classroom = await db.get(Classroom, classroom_id)
    if classroom is None:
        raise NotFound("Turma não encontrada.")
    if await db.get(ClassroomMember, (classroom_id, user.id)) is None:
        raise Forbidden("Você não participa desta turma.")
    return classroom


async def owned_classroom(db: AsyncSession, user: User, classroom_id: UUID) -> Classroom:
    classroom = await member_classroom(db, user, classroom_id)
    if classroom.professor_id != user.id:
        raise Forbidden("Apenas o professor da turma pode fazer isso.")
    return classroom


async def conversation_student(
    db: AsyncSession, user: User, classroom_id: UUID, student_id: UUID
) -> User:
    """Dono da conversa, se quem pede é ele ou o professor da turma."""
    classroom = await member_classroom(db, user, classroom_id)
    if user.id not in (student_id, classroom.professor_id):
        raise Forbidden("Esta conversa é particular.")
    student = await db.get(User, student_id)
    member = await db.get(ClassroomMember, (classroom_id, student_id))
    if student is None or member is None or student_id == classroom.professor_id:
        raise NotFound("Aluno não encontrado nesta turma.")
    return student


async def readable_exercise(db: AsyncSession, user: User, exercise_id: UUID) -> Exercise:
    exercise = await db.get(Exercise, exercise_id)
    if exercise is None:
        raise NotFound("Exercício não encontrado.")
    await member_classroom(db, user, exercise.classroom_id)
    return exercise


async def check_exercise_in_classroom(
    db: AsyncSession, exercise_id: UUID | None, classroom_id: UUID
) -> None:
    if exercise_id is None:
        return
    exercise = await db.get(Exercise, exercise_id)
    if exercise is None or exercise.classroom_id != classroom_id:
        raise NotFound("Exercício não encontrado nesta turma.")


def visible_submissions(user: User, classroom: Classroom) -> ColumnElement[bool]:
    """Filtro SQL: envios privados só aparecem para o autor e o professor da turma."""
    in_classroom = Submission.classroom_id == classroom.id
    if classroom.professor_id == user.id:
        return in_classroom
    return in_classroom & or_(
        Submission.visibility == Visibility.CLASS_FEED, Submission.author_id == user.id
    )


async def readable_submission(db: AsyncSession, user: User, submission_id: UUID) -> Submission:
    submission = await db.get(Submission, submission_id)
    if submission is None:
        raise NotFound("Envio não encontrado.")
    classroom = await member_classroom(db, user, submission.classroom_id)
    if (
        submission.visibility == Visibility.PRIVATE
        and submission.author_id != user.id
        and classroom.professor_id != user.id
    ):
        raise Forbidden("Este envio é privado.")
    return submission


async def readable_attachment(db: AsyncSession, user: User, attachment_id: UUID) -> Attachment:
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise NotFound("Anexo não encontrado.")
    if attachment.owner_type == OwnerType.SUBMISSION:
        await readable_submission(db, user, attachment.owner_id)
    else:
        await member_classroom(db, user, attachment.classroom_id)
    return attachment
