"""Cadernos de pesquisa."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, Db
from app.api.schemas import (
    FeedbackIn,
    NotebookContent,
    NotebookIn,
    NotebookNew,
    NotebookOut,
    NotebookRef,
    SubmissionOut,
    submission_out,
)
from app.core.errors import Conflict, Forbidden, NotFound
from app.db.models import Notebook, Submission, User
from app.services.access import member_classroom

router = APIRouter(tags=["notebooks"])


async def _readable(
    db: AsyncSession, user: User, notebook_id: UUID, *, lock: bool = False
) -> tuple[Notebook, bool]:
    """Devolve o caderno e se quem pede é o professor da turma."""
    # A trava evita que duas gravações simultâneas passem pela mesma conferência de versão.
    options = {"with_for_update": {"of": Notebook}} if lock else {}
    notebook = await db.get(Notebook, notebook_id, **options)
    if notebook is None:
        raise NotFound("Caderno não encontrado.")
    classroom = await member_classroom(db, user, notebook.classroom_id)
    is_professor = classroom.professor_id == user.id
    if notebook.author_id != user.id and not (is_professor and notebook.shared):
        raise Forbidden("Este caderno não foi compartilhado com você.")
    return notebook, is_professor


async def _own(db: AsyncSession, user: User, notebook_id: UUID) -> Notebook:
    notebook, _ = await _readable(db, user, notebook_id, lock=True)
    if notebook.author_id != user.id:
        raise Forbidden("Só o autor pode alterar o caderno.")
    return notebook


@router.get("/classrooms/{classroom_id}/notebooks")
async def index(classroom_id: UUID, user: CurrentUser, db: Db) -> list[NotebookRef]:
    classroom = await member_classroom(db, user, classroom_id)
    mine = Notebook.author_id == user.id
    allowed = or_(mine, Notebook.shared) if classroom.professor_id == user.id else mine
    query = (
        select(Notebook)
        .where(Notebook.classroom_id == classroom_id, allowed)
        .order_by(Notebook.updated_at.desc(), Notebook.id)
    )
    return [NotebookRef.model_validate(notebook) for notebook in await db.scalars(query)]


@router.post("/classrooms/{classroom_id}/notebooks", status_code=201)
async def create(
    classroom_id: UUID, payload: NotebookNew, user: CurrentUser, db: Db
) -> NotebookOut:
    await member_classroom(db, user, classroom_id)
    notebook = Notebook(
        classroom_id=classroom_id,
        author=user,
        title=payload.title,
        content=NotebookContent().model_dump(mode="json"),
    )
    db.add(notebook)
    await db.commit()
    await db.refresh(notebook)
    return NotebookOut.model_validate(notebook)


@router.get("/notebooks/{notebook_id}")
async def detail(notebook_id: UUID, user: CurrentUser, db: Db) -> NotebookOut:
    notebook, _ = await _readable(db, user, notebook_id)
    return NotebookOut.model_validate(notebook)


@router.put("/notebooks/{notebook_id}")
async def update(notebook_id: UUID, payload: NotebookIn, user: CurrentUser, db: Db) -> NotebookOut:
    notebook = await _own(db, user, notebook_id)
    if notebook.updated_at != payload.base:
        raise Conflict("Este caderno foi alterado em outra aba. Recarregue a página.")
    notebook.title = payload.title
    notebook.content = payload.content.model_dump(mode="json")
    notebook.shared = payload.shared
    notebook.updated_at = datetime.now(UTC)
    await db.commit()
    return NotebookOut.model_validate(notebook)


@router.put("/notebooks/{notebook_id}/feedback")
async def give_feedback(
    notebook_id: UUID, payload: FeedbackIn, user: CurrentUser, db: Db
) -> NotebookOut:
    notebook, is_professor = await _readable(db, user, notebook_id, lock=True)
    if not is_professor:
        raise Forbidden("Só o professor da turma escreve a devolutiva.")
    notebook.feedback = payload.feedback
    await db.commit()
    return NotebookOut.model_validate(notebook)


@router.delete("/notebooks/{notebook_id}", status_code=204)
async def delete(notebook_id: UUID, user: CurrentUser, db: Db) -> None:
    await db.delete(await _own(db, user, notebook_id))
    await db.commit()


@router.get("/classrooms/{classroom_id}/submissions/mine")
async def my_submissions(classroom_id: UUID, user: CurrentUser, db: Db) -> list[SubmissionOut]:
    """O que a pessoa já resolveu na turma, para levar ao caderno."""
    await member_classroom(db, user, classroom_id)
    query = (
        select(Submission)
        .where(Submission.classroom_id == classroom_id, Submission.author_id == user.id)
        .order_by(Submission.created_at.desc())
        .limit(100)
    )
    return [submission_out(submission, []) for submission in await db.scalars(query)]
