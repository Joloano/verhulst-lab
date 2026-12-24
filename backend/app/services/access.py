"""Regras de acesso por turma. Toda leitura ou escrita de conteúdo passa por aqui."""

from uuid import UUID

from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, Forbidden, NotFound
from app.db.models import (
    Attachment,
    Classroom,
    ClassroomMember,
    Exercise,
    OwnerType,
    Round,
    SavedGraph,
    Submission,
    User,
    Visibility,
)


async def member_classroom(
    db: AsyncSession, user: User, classroom_id: UUID, *, even_archived: bool = False
) -> Classroom:
    """Toda rota de turma passa por aqui, então uma nova já nasce recusando mudar a arquivada."""
    classroom = await db.get(Classroom, classroom_id)
    if classroom is None:
        raise NotFound("Turma não encontrada.")
    if await db.get(ClassroomMember, (classroom_id, user.id)) is None:
        raise Forbidden("Você não participa desta turma.")
    if classroom.archived_at is not None and db.info.get("changes") and not even_archived:
        raise Conflict("Esta turma está arquivada, só para leitura.")
    return classroom


async def owned_classroom(
    db: AsyncSession, user: User, classroom_id: UUID, *, even_archived: bool = False
) -> Classroom:
    classroom = await member_classroom(db, user, classroom_id, even_archived=even_archived)
    if classroom.professor_id != user.id:
        raise Forbidden("Apenas o professor da turma pode fazer isso.")
    return classroom


async def check_author_or_professor(
    db: AsyncSession, user: User, author_id: UUID, classroom_id: UUID
) -> None:
    classroom = await member_classroom(db, user, classroom_id)
    if user.id not in (author_id, classroom.professor_id):
        raise Forbidden("Só quem publicou ou o professor da turma pode excluir.")


async def conversation_student(
    db: AsyncSession,
    user: User,
    classroom_id: UUID,
    student_id: UUID,
    *,
    even_archived: bool = False,
) -> User:
    """Dono da conversa, se quem pede é ele ou o professor da turma."""
    classroom = await member_classroom(db, user, classroom_id, even_archived=even_archived)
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
) -> Exercise | None:
    if exercise_id is None:
        return None
    exercise = await db.get(Exercise, exercise_id)
    if exercise is None or exercise.classroom_id != classroom_id:
        raise NotFound("Exercício não encontrado nesta turma.")
    return exercise


async def check_round_in_classroom(
    db: AsyncSession, round_id: UUID | None, classroom_id: UUID
) -> None:
    if round_id is None:
        return
    found = await db.get(Round, round_id)
    if found is None or found.classroom_id != classroom_id:
        raise NotFound("Rodada não encontrada nesta turma.")


def sealed_exercises() -> Select[UUID]:
    """Exercícios de rodadas abertas, cujas soluções ainda são sigilosas entre os alunos."""
    return (
        select(Exercise.id)
        .join(Round, Round.id == Exercise.round_id)
        .where(Round.deadline > func.now())
    )


async def check_single_delivery(db: AsyncSession, user: User, exercise: Exercise) -> None:
    """Na rodada aberta, vale uma entrega por problema: a correção toma o lugar dela."""
    # A trava faz um envio simultâneo, de outra aba, esperar por este e depois ser recusado.
    key = (exercise.classroom_id, user.id)
    await db.get(ClassroomMember, key, with_for_update=True)
    delivered = select(Submission.id).where(
        Submission.author_id == user.id,
        Submission.exercise_id == exercise.id,
        Submission.exercise_id.in_(sealed_exercises()),
    )
    if await db.scalar(delivered.limit(1)) is not None:
        raise Conflict("Você já entregou este problema. Corrija ou retire a entrega anterior.")


def visible_submissions(user: User, classroom: Classroom) -> ColumnElement[bool]:
    """Filtro SQL: envios privados ou de rodada aberta só aparecem ao autor e ao professor."""
    in_classroom = Submission.classroom_id == classroom.id
    if classroom.professor_id == user.id:
        return in_classroom
    released = or_(
        Submission.exercise_id.is_(None), Submission.exercise_id.not_in(sealed_exercises())
    )
    return in_classroom & or_(
        (Submission.visibility == Visibility.CLASS_FEED) & released,
        Submission.author_id == user.id,
    )


def visible_graphs(user: User, classroom: Classroom) -> ColumnElement[bool]:
    """Gráficos de colegas em uma rodada aberta entregariam parte da solução."""
    in_classroom = SavedGraph.classroom_id == classroom.id
    if classroom.professor_id == user.id:
        return in_classroom
    released = or_(
        SavedGraph.exercise_id.is_(None),
        SavedGraph.exercise_id.not_in(sealed_exercises()),
        SavedGraph.author_id == classroom.professor_id,
    )
    return in_classroom & or_(
        SavedGraph.author_id == user.id, released & SavedGraph.private.is_(False)
    )


async def readable_submission(db: AsyncSession, user: User, submission_id: UUID) -> Submission:
    submission = await db.get(Submission, submission_id)
    if submission is None:
        raise NotFound("Envio não encontrado.")
    classroom = await member_classroom(db, user, submission.classroom_id)
    if user.id not in (submission.author_id, classroom.professor_id):
        if submission.visibility == Visibility.PRIVATE:
            raise Forbidden("Este envio é privado.")
        if submission.sealed_until is not None:
            raise Forbidden("Esta solução abre para a turma quando o prazo da rodada terminar.")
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
