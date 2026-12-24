"""Contas: SIAPE do professor, matrícula do aluno e o que cada um pode alterar."""

import re
import secrets
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, exists, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, Forbidden, Invalid, NotFound
from app.db.models import (
    ActivityResponse,
    Attachment,
    Classroom,
    ClassroomMember,
    Comment,
    Draft,
    Message,
    Notebook,
    NotebookImage,
    OwnerType,
    Role,
    SavedGraph,
    SentNotice,
    Submission,
    User,
    Visibility,
)
from app.services.notebooks import unused_files
from app.services.removal import delete_classrooms, delete_submissions
from app.services.sessions import close_all_sessions

SIAPE = re.compile(r"\d{7}")
STUDENT_NUMBER = re.compile(r"[A-Z0-9][A-Z0-9.\-]{2,19}")
# Sem caracteres parecidos: a senha provisória costuma ser ditada ou copiada à mão.
READABLE_CHARACTERS = "abcdefghjkmnpqrstuvwxyz23456789"


def clean_registration(role: Role, value: str) -> str:
    number = re.sub(r"\s+", "", value).upper()
    if role == Role.PROFESSOR:
        if not SIAPE.fullmatch(number):
            raise Invalid("O SIAPE tem 7 dígitos, sem pontos nem traços.")
    elif not STUDENT_NUMBER.fullmatch(number):
        raise Invalid("A matrícula tem de 3 a 20 letras ou números.")
    return number


def temporary_password() -> str:
    parts = ("".join(secrets.choice(READABLE_CHARACTERS) for _ in range(4)) for _ in range(3))
    return "-".join(parts)


async def commit_account(
    db: AsyncSession, role: Role, membership: ClassroomMember | None = None
) -> None:
    """Confirma a transação, explicando qual dado já pertence a outra conta."""
    try:
        # A conta precisa existir antes da matrícula na turma, na mesma transação.
        await db.flush()
        if membership is not None:
            db.add(membership)
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        if "uq_users_registration" in str(error.orig):
            label = "este SIAPE" if role == Role.PROFESSOR else "esta matrícula"
            raise Conflict(f"Já existe uma conta com {label}.") from error
        if "uq_users_email" in str(error.orig):
            raise Conflict("Já existe uma conta com este e-mail.") from error
        raise


def canonical_login(login: str) -> str:
    """Forma única de um login, para a busca da conta e para os limites de tentativas.

    Os dois precisam usar a mesma: o que leva à mesma conta entra na mesma contagem.
    """
    return login.strip().lower() if "@" in login else re.sub(r"\s+", "", login).upper()


async def find_by_login(db: AsyncSession, login: str) -> User | None:
    """Aceita SIAPE, matrícula ou e-mail no mesmo campo."""
    value = canonical_login(login)
    column = User.email if "@" in value else User.registration
    user: User | None = await db.scalar(select(User).where(column == value))
    return user


async def list_students(db: AsyncSession, classroom: Classroom, search: str) -> Sequence[User]:
    query = (
        select(User)
        .join(ClassroomMember, ClassroomMember.user_id == User.id)
        .where(ClassroomMember.classroom_id == classroom.id, User.id != classroom.professor_id)
        .order_by(func.lower(User.name), User.id)
    )
    if term := search.strip():
        query = query.where(
            or_(
                User.name.icontains(term, autoescape=True),
                User.registration.icontains(term, autoescape=True),
                User.email.icontains(term, autoescape=True),
            )
        )
    return (await db.scalars(query)).all()


async def classroom_student(db: AsyncSession, classroom: Classroom, user_id: UUID) -> User:
    member = await db.get(ClassroomMember, (classroom.id, user_id))
    student = await db.get(User, user_id)
    if member is None or student is None or user_id == classroom.professor_id:
        raise NotFound("Aluno não encontrado nesta turma.")
    return student


def check_managed(professor: User, student: User) -> None:
    """Só quem criou a conta a altera.

    Qualquer pessoa pode se cadastrar como professor. Sem esta regra, bastaria ter um aluno na
    turma para redefinir a senha dele e tomar a conta.
    """
    if student.role != Role.STUDENT or student.created_by_id != professor.id:
        raise Forbidden("Esta conta foi criada pelo próprio aluno, e só ele pode alterá-la.")


async def _delete_unused(db: AsyncSession, professor: User, students: Iterable[UUID]) -> bool:
    """Exclui, destas, as contas que o professor criou e que ficaram sem turma e sem nada feito."""
    work = [
        exists().where(model.author_id == User.id)
        for model in (Submission, Comment, SavedGraph, Message, Notebook)
    ]
    # As respostas das aulas também são trabalho do aluno e do professor.
    work.append(exists().where(ActivityResponse.user_id == User.id))
    in_use = or_(exists().where(ClassroomMember.user_id == User.id), *work)
    mine = User.id.in_(list(students)) & (User.created_by_id == professor.id)
    deleted = await db.scalars(delete(User).where(mine, ~in_use).returning(User.id))
    return bool(deleted.all())


async def remove_student(
    db: AsyncSession, professor: User, classroom: Classroom, student: User
) -> bool:
    """Tira o aluno da turma. Devolve `True` se a conta, sem uso, também foi excluída."""
    await db.execute(
        delete(ClassroomMember).where(
            ClassroomMember.classroom_id == classroom.id, ClassroomMember.user_id == student.id
        )
    )
    account_deleted = await _delete_unused(db, professor, [student.id])
    await db.commit()
    return account_deleted


async def remove_classroom(db: AsyncSession, professor: User, classroom: Classroom) -> list[str]:
    """Apaga a turma e devolve as chaves de arquivos a apagar do storage."""
    members = await db.scalars(
        select(ClassroomMember.user_id).where(ClassroomMember.classroom_id == classroom.id)
    )
    students = members.all()
    keys = await delete_classrooms(db, Classroom.id == classroom.id)
    await _delete_unused(db, professor, students)
    await db.commit()
    return keys


async def close_account(db: AsyncSession, user: User) -> list[str]:
    """Encerra a conta e devolve as chaves de arquivos a apagar do storage.

    O que a turma via, em turmas de outros professores, permanece sem identificar a pessoa. O que
    era só dela é apagado.
    """
    owned = select(Classroom.id).where(Classroom.professor_id == user.id)
    has_students = await db.scalar(
        select(
            exists().where(
                ClassroomMember.classroom_id.in_(owned), ClassroomMember.user_id != user.id
            )
        )
    )
    if has_students:
        raise Conflict("Suas turmas ainda têm alunos. Exclua-as ou remova os alunos antes.")
    private_work = Submission.visibility == Visibility.PRIVATE
    keys = await delete_submissions(db, (Submission.author_id == user.id) & private_work)
    # O nome do arquivo costuma ter o da pessoa. A extensão é a que o sistema deu ao guardá-lo.
    sent = select(Submission.id).where(Submission.author_id == user.id)
    extension = func.substring(Attachment.storage_key, r"\.\w+$")
    await db.execute(
        update(Attachment)
        .where(Attachment.owner_type == OwnerType.SUBMISSION, Attachment.owner_id.in_(sent))
        .values(original_filename=func.concat("solucao", extension))
    )
    private_graphs = (SavedGraph.author_id == user.id) & SavedGraph.private
    snapshots = await db.scalars(select(SavedGraph.snapshot_storage_key).where(private_graphs))
    figures = await db.scalars(
        select(NotebookImage.storage_key).join(Notebook).where(Notebook.author_id == user.id)
    )
    images = {*snapshots, *figures}
    await db.execute(delete(SavedGraph).where(private_graphs))
    await db.execute(delete(ActivityResponse).where(ActivityResponse.user_id == user.id))
    await db.execute(delete(Draft).where(Draft.user_id == user.id))
    await db.execute(delete(SentNotice).where(SentNotice.user_id == user.id))
    # Dúvidas e cadernos são particulares, ao contrário do que foi publicado no mural.
    await db.execute(delete(Message).where(Message.student_id == user.id))
    await db.execute(delete(Notebook).where(Notebook.author_id == user.id))
    keys += await unused_files(db, images)
    keys += await delete_classrooms(db, Classroom.professor_id == user.id)
    await db.execute(delete(ClassroomMember).where(ClassroomMember.user_id == user.id))
    await close_all_sessions(db, user.id)
    user.name = "Conta excluída"
    user.email = None
    user.registration = None
    user.password_hash = ""
    user.token_version += 1
    user.deleted_at = datetime.now(UTC)
    await db.commit()
    return keys
