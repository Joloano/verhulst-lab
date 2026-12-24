"""Cadastro de alunos, feito pelo professor dono da turma.

Em uma turma arquivada, as contas que ele criou continuam aos cuidados dele: quem esquece a senha
precisa de uma nova para consultar o que fez.
"""

import asyncio
from uuid import UUID, uuid4

from fastapi import APIRouter

from app.api.deps import CurrentUser, Db
from app.api.schemas import (
    StudentCreatedOut,
    StudentIn,
    StudentOut,
    StudentPatch,
    StudentRemovedOut,
    TemporaryPasswordOut,
)
from app.core.audit import audit
from app.core.security import hash_password
from app.db.models import ClassroomMember, Role, User
from app.services.access import owned_classroom
from app.services.accounts import (
    check_managed,
    classroom_student,
    clean_registration,
    commit_account,
    list_students,
    remove_student,
    temporary_password,
)
from app.services.sessions import close_all_sessions

router = APIRouter(prefix="/classrooms/{classroom_id}/students", tags=["students"])


def _out(student: User, professor: User) -> StudentOut:
    return StudentOut(
        id=student.id,
        name=student.name,
        registration=student.registration,
        email=student.email,
        managed=student.role == Role.STUDENT and student.created_by_id == professor.id,
        must_change_password=student.must_change_password,
    )


@router.get("")
async def index(classroom_id: UUID, user: CurrentUser, db: Db, q: str = "") -> list[StudentOut]:
    classroom = await owned_classroom(db, user, classroom_id)
    return [_out(student, user) for student in await list_students(db, classroom, q)]


@router.post("", status_code=201)
async def create(
    classroom_id: UUID, payload: StudentIn, user: CurrentUser, db: Db
) -> StudentCreatedOut:
    classroom = await owned_classroom(db, user, classroom_id)
    password = temporary_password()
    student = User(
        id=uuid4(),
        name=payload.name,
        registration=clean_registration(Role.STUDENT, payload.registration),
        email=payload.email,
        role=Role.STUDENT,
        password_hash=await asyncio.to_thread(hash_password, password),
        created_by_id=user.id,
        must_change_password=True,
    )
    db.add(student)
    membership = ClassroomMember(classroom_id=classroom.id, user_id=student.id)
    # Matrícula já cadastrada dá 409: incluir a conta existente revelaria de quem ela é.
    # Esse aluno entra pelo código da turma.
    await commit_account(db, Role.STUDENT, membership)
    return StudentCreatedOut(student=_out(student, user), temporary_password=password)


@router.patch("/{student_id}")
async def update(
    classroom_id: UUID, student_id: UUID, payload: StudentPatch, user: CurrentUser, db: Db
) -> StudentOut:
    classroom = await owned_classroom(db, user, classroom_id, even_archived=True)
    student = await classroom_student(db, classroom, student_id)
    check_managed(user, student)
    if payload.name is not None:
        student.name = payload.name
    if payload.registration is not None:
        student.registration = clean_registration(Role.STUDENT, payload.registration)
    if "email" in payload.model_fields_set:
        student.email = payload.email
    await commit_account(db, Role.STUDENT)
    return _out(student, user)


@router.post("/{student_id}/reset-password")
async def reset_password(
    classroom_id: UUID, student_id: UUID, user: CurrentUser, db: Db
) -> TemporaryPasswordOut:
    classroom = await owned_classroom(db, user, classroom_id, even_archived=True)
    student = await classroom_student(db, classroom, student_id)
    check_managed(user, student)
    password = temporary_password()
    student.password_hash = await asyncio.to_thread(hash_password, password)
    student.must_change_password = True
    student.token_version += 1
    await close_all_sessions(db, student.id)
    await db.commit()
    audit("student.password_reset", professor_id=user.id, student_id=student.id)
    return TemporaryPasswordOut(temporary_password=password)


@router.delete("/{student_id}")
async def remove(
    classroom_id: UUID, student_id: UUID, user: CurrentUser, db: Db
) -> StudentRemovedOut:
    classroom = await owned_classroom(db, user, classroom_id)
    student = await classroom_student(db, classroom, student_id)
    account_deleted = await remove_student(db, user, classroom, student)
    audit("student.removed", professor_id=user.id, student_id=student_id)
    return StudentRemovedOut(account_deleted=account_deleted)
