from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request
from sqlalchemy import select

from app.api.deps import CurrentUser, Db, Professor, Storage
from app.api.schemas import (
    ClassroomIn,
    ClassroomOut,
    ClassroomPatch,
    FeedOut,
    JoinIn,
    feed_item,
)
from app.core.audit import audit
from app.core.errors import Conflict, NotFound
from app.db.models import Classroom, ClassroomMember
from app.services.access import member_classroom, owned_classroom
from app.services.accounts import remove_classroom
from app.services.classrooms import add_member, create_classroom, new_invite_code
from app.services.feed import FeedFilter, load_feed
from app.services.storage import delete_files

router = APIRouter(prefix="/classrooms", tags=["classrooms"])


@router.post("", status_code=201)
async def create(payload: ClassroomIn, user: Professor, db: Db) -> ClassroomOut:
    classroom = await create_classroom(db, user, payload.title, payload.description)
    await db.commit()
    return ClassroomOut.model_validate(classroom)


@router.post("/join")
async def join(request: Request, payload: JoinIn, user: CurrentUser, db: Db) -> ClassroomOut:
    # O código é curto: o limite impede descobri-lo por tentativa e erro.
    await request.app.state.join_limiter.check(str(user.id))
    query = select(Classroom).where(Classroom.invite_code == payload.invite_code)
    classroom = await db.scalar(query)
    if classroom is None:
        raise NotFound("Código de convite não encontrado.")
    if classroom.archived_at is not None:
        raise Conflict("Esta turma está arquivada e não recebe novos alunos.")
    await add_member(db, classroom, user)
    await db.commit()
    return ClassroomOut.model_validate(classroom)


@router.get("")
async def list_mine(user: CurrentUser, db: Db) -> list[ClassroomOut]:
    query = (
        select(Classroom)
        .join(ClassroomMember, ClassroomMember.classroom_id == Classroom.id)
        .where(ClassroomMember.user_id == user.id)
        .order_by(Classroom.created_at.desc())
    )
    return [ClassroomOut.model_validate(c) for c in await db.scalars(query)]


@router.get("/{classroom_id}")
async def detail(classroom_id: UUID, user: CurrentUser, db: Db) -> ClassroomOut:
    return ClassroomOut.model_validate(await member_classroom(db, user, classroom_id))


@router.patch("/{classroom_id}")
async def update(
    classroom_id: UUID, payload: ClassroomPatch, user: CurrentUser, db: Db
) -> ClassroomOut:
    classroom = await owned_classroom(db, user, classroom_id, even_archived=True)
    if payload.title is not None:
        classroom.title = payload.title
    if payload.description is not None:
        classroom.description = payload.description
    if payload.archived is not None:
        classroom.archived_at = datetime.now(UTC) if payload.archived else None
    await db.commit()
    return ClassroomOut.model_validate(classroom)


@router.delete("/{classroom_id}", status_code=204)
async def remove(classroom_id: UUID, user: CurrentUser, db: Db, storage: Storage) -> None:
    """Apaga tudo o que há na turma. Os cadernos continuam com quem os escreveu."""
    classroom = await owned_classroom(db, user, classroom_id)
    files = await remove_classroom(db, user, classroom)
    audit("classroom.deleted", user_id=user.id, classroom_id=classroom_id)
    await delete_files(storage, files)


@router.post("/{classroom_id}/invite-code")
async def rotate_invite_code(classroom_id: UUID, user: CurrentUser, db: Db) -> ClassroomOut:
    """Troca o convite; o código anterior deixa de funcionar."""
    classroom = await owned_classroom(db, user, classroom_id)
    classroom.invite_code = await new_invite_code(db)
    await db.commit()
    return ClassroomOut.model_validate(classroom)


@router.get("/{classroom_id}/feed")
async def feed(
    classroom_id: UUID,
    user: CurrentUser,
    db: Db,
    kind: FeedFilter = "all",
    cursor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> FeedOut:
    classroom = await member_classroom(db, user, classroom_id)
    page = await load_feed(db, user, classroom, kind=kind, cursor=cursor, limit=limit)
    return FeedOut(items=[feed_item(e, user) for e in page.entries], next_cursor=page.next_cursor)
