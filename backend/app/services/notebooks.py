"""Cadernos de pesquisa: são do autor, e não da turma em que ele os começou."""

from collections.abc import Iterable, Sequence
from uuid import UUID

from sqlalchemy import select, union
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Forbidden, NotFound
from app.db.models import Notebook, NotebookImage, SavedGraph, User


def is_reviewer(notebook: Notebook, user: User) -> bool:
    """Se a pessoa é o professor da turma do caderno, que ainda existe."""
    return notebook.classroom is not None and notebook.classroom.professor_id == user.id


async def readable_notebook(
    db: AsyncSession, user: User, notebook_id: UUID, *, lock: bool = False
) -> Notebook:
    """O autor lê sempre, dentro ou fora da turma; o professor, só o que foi compartilhado."""
    # A trava evita que duas gravações simultâneas passem pela mesma conferência de versão.
    locking = {"of": Notebook} if lock else None
    notebook = await db.get(Notebook, notebook_id, with_for_update=locking)
    if notebook is None:
        raise NotFound("Caderno não encontrado.")
    if notebook.author_id != user.id and not (notebook.shared and is_reviewer(notebook, user)):
        raise Forbidden("Este caderno não foi compartilhado com você.")
    return notebook


async def own_notebook(db: AsyncSession, user: User, notebook_id: UUID) -> Notebook:
    notebook = await readable_notebook(db, user, notebook_id, lock=True)
    if notebook.author_id != user.id:
        raise Forbidden("Só o autor pode alterar o caderno.")
    return notebook


async def choose_images(
    db: AsyncSession, notebook: Notebook, graph_ids: Sequence[UUID]
) -> list[str]:
    """Acerta as figuras do caderno e devolve os arquivos das que saíram.

    Só entram gráficos do próprio autor. A figura guarda o caminho do arquivo, porque o gráfico
    pode ser excluído, sozinho ou com a turma. O que não existe mais fica de fora.
    """
    removed = [image for image in notebook.images if image.graph_id not in graph_ids]
    for image in removed:
        notebook.images.remove(image)
    missing = set(graph_ids) - {image.graph_id for image in notebook.images}
    # A trava impede que o gráfico seja excluído, com o arquivo, antes de a figura existir.
    graphs = await db.scalars(
        select(SavedGraph)
        .where(SavedGraph.id.in_(missing), SavedGraph.author_id == notebook.author_id)
        .with_for_update(read=True, of=SavedGraph)
    )
    found = {graph.id: (graph.title, graph.snapshot_storage_key) for graph in graphs}
    # O gráfico pode já existir só como figura de outro caderno, de que este é uma cópia.
    copies = await db.scalars(
        select(NotebookImage)
        .join(Notebook)
        .where(
            NotebookImage.graph_id.in_(missing - found.keys()),
            Notebook.author_id == notebook.author_id,
        )
    )
    found |= {image.graph_id: (image.title, image.storage_key) for image in copies}
    for graph_id, (title, key) in found.items():
        notebook.images.append(NotebookImage(graph_id=graph_id, title=title, storage_key=key))
    return [image.storage_key for image in removed]


async def unused_files(db: AsyncSession, keys: Iterable[str]) -> list[str]:
    """Dos arquivos dados, os que nem gráfico nem figura de caderno usam mais."""
    candidates = set(keys)
    await db.flush()
    in_use = await db.scalars(
        union(
            select(SavedGraph.snapshot_storage_key).where(
                SavedGraph.snapshot_storage_key.in_(candidates)
            ),
            select(NotebookImage.storage_key).where(NotebookImage.storage_key.in_(candidates)),
        )
    )
    return sorted(candidates - set(in_use))
