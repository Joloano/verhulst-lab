from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Attachment, OwnerType
from app.services.storage import StorageService, delete_files
from app.services.uploads import ValidatedFile


async def commit_with_files(
    db: AsyncSession,
    storage: StorageService,
    files: Sequence[ValidatedFile],
    *,
    owner_type: OwnerType,
    owner_id: UUID,
    classroom_id: UUID,
) -> list[Attachment]:
    """Confirma a transação junto com os arquivos; se ela falhar, eles são apagados."""
    now = datetime.now(UTC)
    attachments = [
        Attachment(
            owner_type=owner_type,
            owner_id=owner_id,
            classroom_id=classroom_id,
            original_filename=file.filename,
            storage_key=f"{classroom_id}/{uuid4()}.{file.extension}",
            mime_type=file.mime_type,
            size_bytes=len(file.data),
            page_count=file.page_count,
            # Mantém a ordem em que a pessoa escolheu as páginas.
            created_at=now + timedelta(microseconds=position),
        )
        for position, file in enumerate(files)
    ]
    db.add_all(attachments)
    saved: list[str] = []
    try:
        for attachment, file in zip(attachments, files, strict=True):
            saved.append(attachment.storage_key)
            await storage.save(attachment.storage_key, file.data, file.mime_type)
        await db.commit()
    except Exception:
        await delete_files(storage, saved)
        raise
    return attachments


async def attachments_by_owner(
    db: AsyncSession, owner_ids: Iterable[UUID]
) -> dict[UUID, list[Attachment]]:
    query = (
        select(Attachment)
        .where(Attachment.owner_id.in_(list(owner_ids)))
        .order_by(Attachment.created_at)
    )
    grouped: defaultdict[UUID, list[Attachment]] = defaultdict(list)
    for attachment in await db.scalars(query):
        grouped[attachment.owner_id].append(attachment)
    return grouped
