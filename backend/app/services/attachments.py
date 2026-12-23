from collections import defaultdict
from collections.abc import Iterable
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Attachment, OwnerType
from app.services.storage import StorageService
from app.services.uploads import ValidatedFile


async def commit_with_file(
    db: AsyncSession,
    storage: StorageService,
    file: ValidatedFile | None,
    *,
    owner_type: OwnerType,
    owner_id: UUID,
    classroom_id: UUID,
) -> list[Attachment]:
    """Confirma a transação junto com o arquivo; se ela falhar, o arquivo é apagado."""
    if file is None:
        await db.commit()
        return []
    key = f"{classroom_id}/{uuid4()}.{file.extension}"
    attachment = Attachment(
        owner_type=owner_type,
        owner_id=owner_id,
        classroom_id=classroom_id,
        original_filename=file.filename,
        storage_key=key,
        mime_type=file.mime_type,
        size_bytes=len(file.data),
        page_count=file.page_count,
    )
    db.add(attachment)
    await storage.save(key, file.data, file.mime_type)
    try:
        await db.commit()
    except Exception:
        await storage.delete(key)
        raise
    return [attachment]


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
