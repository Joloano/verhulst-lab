import secrets

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Classroom, ClassroomMember, User

# Sem 0/O, 1/I/L: o código costuma ser copiado do quadro.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


async def new_invite_code(db: AsyncSession) -> str:
    while True:
        code = "EDO-" + "".join(secrets.choice(ALPHABET) for _ in range(4))
        if await db.scalar(select(Classroom.id).where(Classroom.invite_code == code)) is None:
            return code


async def create_classroom(
    db: AsyncSession, professor: User, title: str, description: str
) -> Classroom:
    classroom = Classroom(
        title=title,
        description=description,
        invite_code=await new_invite_code(db),
        professor=professor,
    )
    db.add(classroom)
    await db.flush()
    db.add(ClassroomMember(classroom_id=classroom.id, user_id=professor.id))
    return classroom


async def add_member(db: AsyncSession, classroom: Classroom, user: User) -> None:
    """Idempotente: entrar de novo na mesma turma não é erro."""
    if await db.get(ClassroomMember, (classroom.id, user.id)) is None:
        db.add(ClassroomMember(classroom_id=classroom.id, user_id=user.id))
