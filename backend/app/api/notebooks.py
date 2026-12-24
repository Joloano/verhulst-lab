"""Cadernos de pesquisa."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Response
from sqlalchemy import Select, select
from sqlalchemy.orm import defer, lazyload

from app.api.deps import CurrentUser, Db, Storage
from app.api.schemas import (
    ClassroomRef,
    FeedbackIn,
    NotebookContent,
    NotebookIn,
    NotebookNew,
    NotebookOut,
    NotebookRef,
)
from app.core.errors import Conflict, Forbidden, NotFound
from app.db.models import Notebook
from app.services.access import member_classroom, owned_classroom
from app.services.notebooks import (
    choose_images,
    is_reviewer,
    own_notebook,
    readable_notebook,
    unused_files,
)
from app.services.storage import delete_files

router = APIRouter(tags=["notebooks"])


def _out(notebook: Notebook) -> NotebookOut:
    classroom = notebook.classroom
    return NotebookOut(
        id=notebook.id,
        title=notebook.title,
        author=notebook.author,
        classroom=ClassroomRef.model_validate(classroom) if classroom else None,
        shared=notebook.shared,
        updated_at=notebook.updated_at,
        feedback_at=notebook.feedback_at,
        feedback_unread=notebook.feedback_unread,
        changed_since_feedback=notebook.changed_since_feedback,
        content=NotebookContent.model_validate(notebook.content),
        figure_titles={image.graph_id: image.title for image in notebook.images},
        feedback=notebook.feedback,
    )


async def _list(db: Db, query: Select[Notebook]) -> list[NotebookRef]:
    ordered = query.order_by(Notebook.updated_at.desc(), Notebook.id).options(
        # A barra consulta a lista a cada 30 segundos: o texto dos cadernos fica de fora.
        defer(Notebook.content),
        defer(Notebook.feedback),
        lazyload(Notebook.images),
    )
    return [NotebookRef.model_validate(notebook) for notebook in await db.scalars(ordered)]


@router.get("/notebooks")
async def index(user: CurrentUser, db: Db) -> list[NotebookRef]:
    """Todos os cadernos da pessoa, inclusive de turmas de que ela saiu."""
    return await _list(db, select(Notebook).where(Notebook.author_id == user.id))


@router.get("/classrooms/{classroom_id}/notebooks")
async def shared_in_classroom(classroom_id: UUID, user: CurrentUser, db: Db) -> list[NotebookRef]:
    """O que a turma compartilhou com o professor."""
    await owned_classroom(db, user, classroom_id)
    query = select(Notebook).where(
        Notebook.classroom_id == classroom_id, Notebook.shared, Notebook.author_id != user.id
    )
    return await _list(db, query)


@router.post("/notebooks", status_code=201)
async def create(payload: NotebookNew, user: CurrentUser, db: Db) -> NotebookOut:
    if payload.classroom_id is not None:
        await member_classroom(db, user, payload.classroom_id)
    notebook = Notebook(
        classroom_id=payload.classroom_id,
        author=user,
        title=payload.title,
        content=NotebookContent().model_dump(mode="json"),
    )
    db.add(notebook)
    await db.commit()
    await db.refresh(notebook)
    return _out(notebook)


@router.get("/notebooks/{notebook_id}")
async def detail(notebook_id: UUID, user: CurrentUser, db: Db) -> NotebookOut:
    return _out(await readable_notebook(db, user, notebook_id))


@router.put("/notebooks/{notebook_id}")
async def update(
    notebook_id: UUID, payload: NotebookIn, user: CurrentUser, db: Db, storage: Storage
) -> NotebookOut:
    notebook = await own_notebook(db, user, notebook_id)
    if notebook.updated_at != payload.base:
        raise Conflict("Este caderno foi alterado em outra aba ou aparelho.")
    content = payload.content
    dropped = await choose_images(db, notebook, [figure.graph_id for figure in content.figures])
    # Um gráfico excluído não impede de salvar o texto: a figura dele sai.
    available = {image.graph_id for image in notebook.images}
    content.figures = [figure for figure in content.figures if figure.graph_id in available]
    notebook.title = payload.title
    notebook.content = content.model_dump(mode="json")
    notebook.shared = payload.shared
    notebook.updated_at = datetime.now(UTC)
    unused = await unused_files(db, dropped)
    await db.commit()
    await delete_files(storage, unused)
    return _out(notebook)


@router.get("/notebooks/{notebook_id}/figures/{graph_id}")
async def figure_image(
    notebook_id: UUID, graph_id: UUID, user: CurrentUser, db: Db, storage: Storage
) -> Response:
    notebook = await readable_notebook(db, user, notebook_id)
    image = next((image for image in notebook.images if image.graph_id == graph_id), None)
    if image is None:
        raise NotFound("Figura não encontrada neste caderno.")
    return Response(
        content=await storage.read(image.storage_key),
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.put("/notebooks/{notebook_id}/feedback")
async def give_feedback(
    notebook_id: UUID, payload: FeedbackIn, user: CurrentUser, db: Db
) -> NotebookOut:
    notebook = await readable_notebook(db, user, notebook_id, lock=True)
    if not is_reviewer(notebook, user):
        raise Forbidden("Só o professor da turma escreve a devolutiva.")
    if payload.feedback != notebook.feedback:
        notebook.feedback = payload.feedback
        notebook.feedback_at = datetime.now(UTC) if payload.feedback else None
        await db.commit()
    return _out(notebook)


@router.post("/notebooks/{notebook_id}/feedback/read", status_code=204)
async def read_feedback(notebook_id: UUID, user: CurrentUser, db: Db) -> None:
    """O autor abriu a devolutiva."""
    notebook = await own_notebook(db, user, notebook_id)
    notebook.feedback_seen_at = datetime.now(UTC)
    await db.commit()


@router.delete("/notebooks/{notebook_id}", status_code=204)
async def delete(notebook_id: UUID, user: CurrentUser, db: Db, storage: Storage) -> None:
    notebook = await own_notebook(db, user, notebook_id)
    files = [image.storage_key for image in notebook.images]
    await db.delete(notebook)
    unused = await unused_files(db, files)
    await db.commit()
    await delete_files(storage, unused)
