"""Exclusão do que foi publicado.

Excluir não revela nada: o que a turma não via continua sem ver. As funções devolvem os arquivos a
apagar depois que a transação terminar.
"""

from collections.abc import Iterable

from sqlalchemy import ColumnElement, delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    Attachment,
    Classroom,
    Draft,
    Exercise,
    OwnerType,
    SavedGraph,
    Submission,
    Visibility,
)
from app.services.notebooks import unused_files


async def delete_submissions(db: AsyncSession, chosen: ColumnElement[bool]) -> list[str]:
    """Apaga envios com os arquivos e os comentários."""
    submissions = (await db.scalars(select(Submission).where(chosen))).all()
    files = await delete_submission_files(db, submissions)
    # O rascunho de uma correção não abriria mais.
    await db.execute(delete(Draft).where(Draft.slot.in_([f"solucao-{s.id}" for s in submissions])))
    await db.execute(delete(Submission).where(Submission.id.in_([s.id for s in submissions])))
    return files


async def delete_submission_files(db: AsyncSession, submissions: Iterable[Submission]) -> list[str]:
    ids, hidden = [], set()
    for item in submissions:
        ids.append(item.id)
        if item.visibility == Visibility.PRIVATE or item.sealed_until is not None:
            hidden.add(item.id)
    attachments = (
        await db.scalars(
            select(Attachment).where(
                Attachment.owner_type == OwnerType.SUBMISSION, Attachment.owner_id.in_(ids)
            )
        )
    ).all()
    # Um gráfico recortado do arquivo perde o vínculo com ele, que era o que o escondia.
    sources = [item.id for item in attachments if item.owner_id in hidden]
    await _make_private(db, SavedGraph.source_attachment_id.in_(sources))
    await db.execute(delete(Attachment).where(Attachment.id.in_([a.id for a in attachments])))
    return [item.storage_key for item in attachments]


async def delete_exercise(db: AsyncSession, exercise: Exercise) -> list[str]:
    """Apaga o exercício e os anexos. As soluções dos alunos continuam, sem o vínculo."""
    if exercise.round is not None and exercise.round.is_open:
        # As soluções estavam em sigilo, e o problema pode voltar em outra rodada.
        await db.execute(
            update(Submission)
            .where(Submission.exercise_id == exercise.id)
            .values(visibility=Visibility.PRIVATE)
        )
        await _make_private(
            db,
            (SavedGraph.exercise_id == exercise.id) & (SavedGraph.author_id != exercise.author_id),
        )
    files = await db.scalars(
        delete(Attachment)
        .where(Attachment.owner_type == OwnerType.EXERCISE, Attachment.owner_id == exercise.id)
        .returning(Attachment.storage_key)
    )
    keys = list(files)
    await db.execute(delete(Draft).where(Draft.slot == str(exercise.id)))
    await db.delete(exercise)
    return keys


async def delete_classrooms(db: AsyncSession, chosen: ColumnElement[bool]) -> list[str]:
    """Apaga turmas com tudo o que há nelas, menos os cadernos, que são de quem os escreve."""
    ids = (await db.scalars(select(Classroom.id).where(chosen))).all()
    files = await db.scalars(select(Attachment.storage_key).where(Attachment.classroom_id.in_(ids)))
    snapshots = await db.scalars(
        select(SavedGraph.snapshot_storage_key).where(SavedGraph.classroom_id.in_(ids))
    )
    keys, images = list(files), list(snapshots)
    await db.execute(delete(Classroom).where(Classroom.id.in_(ids)))
    # Um caderno pode usar um gráfico da turma como figura, e então o arquivo fica.
    return keys + await unused_files(db, images)


async def _make_private(db: AsyncSession, chosen: ColumnElement[bool]) -> None:
    await db.execute(update(SavedGraph).where(chosen).values(private=True))
