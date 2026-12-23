from uuid import UUID

from fastapi import APIRouter, Request

from app.api.deps import CurrentUser, Db
from app.api.schemas import CommentIn, ConversationOut, MessageOut
from app.db.models import Message
from app.services.access import conversation_student, member_classroom
from app.services.conversations import load_messages, mark_read, summarize

router = APIRouter(prefix="/classrooms/{classroom_id}/conversations", tags=["conversations"])


@router.get("")
async def index(classroom_id: UUID, user: CurrentUser, db: Db) -> list[ConversationOut]:
    classroom = await member_classroom(db, user, classroom_id)
    return [ConversationOut.model_validate(c) for c in await summarize(db, user, classroom)]


@router.get("/{student_id}")
async def messages(
    classroom_id: UUID, student_id: UUID, user: CurrentUser, db: Db
) -> list[MessageOut]:
    await conversation_student(db, user, classroom_id, student_id)
    found = await load_messages(db, classroom_id, student_id)
    return [MessageOut.model_validate(message) for message in found]


@router.post("/{student_id}", status_code=201)
async def send(
    request: Request,
    classroom_id: UUID,
    student_id: UUID,
    payload: CommentIn,
    user: CurrentUser,
    db: Db,
) -> MessageOut:
    await conversation_student(db, user, classroom_id, student_id)
    await request.app.state.message_limiter.check(str(user.id))
    message = Message(
        classroom_id=classroom_id, student_id=student_id, author_id=user.id, body=payload.body
    )
    db.add(message)
    await db.commit()
    await db.refresh(message)
    return MessageOut.model_validate(message)


@router.post("/{student_id}/read", status_code=204)
async def read(classroom_id: UUID, student_id: UUID, user: CurrentUser, db: Db) -> None:
    await conversation_student(db, user, classroom_id, student_id)
    await mark_read(db, user, classroom_id, student_id)
