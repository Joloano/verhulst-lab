"""Rascunhos do Estúdio: o trabalho em andamento, para continuar em outro aparelho.

Só o autor chega ao próprio rascunho. Nem o professor sabe que ele existe.
"""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path
from pydantic import AwareDatetime, BaseModel, StringConstraints
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentUser, Db
from app.core.errors import Conflict
from app.db.models import Draft
from app.services.access import member_classroom

router = APIRouter(prefix="/classrooms/{classroom_id}/drafts", tags=["drafts"])

UUID_PATTERN = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"
Slot = Annotated[str, Path(pattern=f"^(livre|calor|corda|(solucao-|grafico-)?{UUID_PATTERN})$")]


class DraftOut(BaseModel):
    content: str | None
    # Momento da gravação. Vai em `base` na próxima.
    version: datetime | None


class DraftIn(BaseModel):
    # `None` apaga: o trabalho foi publicado ou voltou ao ponto de partida.
    content: Annotated[str, StringConstraints(max_length=100_000)] | None
    # Versão de que o conteúdo partiu; `None` se não havia nenhuma.
    base: AwareDatetime | None


class DraftVersion(BaseModel):
    version: datetime | None


@router.get("/{slot}")
async def detail(classroom_id: UUID, slot: Slot, user: CurrentUser, db: Db) -> DraftOut:
    await member_classroom(db, user, classroom_id)
    draft = await db.get(Draft, (user.id, classroom_id, slot))
    if draft is None:
        return DraftOut(content=None, version=None)
    return DraftOut(content=draft.content, version=draft.updated_at)


@router.put("/{slot}")
async def save(
    classroom_id: UUID, slot: Slot, payload: DraftIn, user: CurrentUser, db: Db
) -> DraftVersion:
    await member_classroom(db, user, classroom_id)
    draft = await db.get(Draft, (user.id, classroom_id, slot), with_for_update=True)
    changed_elsewhere = Conflict("Este trabalho mudou em outra aba ou aparelho.")
    if payload.base != (draft.updated_at if draft else None):
        raise changed_elsewhere
    now = datetime.now(UTC)
    if payload.content is None:
        if draft is not None:
            await db.delete(draft)
    elif draft is not None:
        draft.content = payload.content
        draft.updated_at = now
    else:
        db.add(
            Draft(
                user_id=user.id,
                classroom_id=classroom_id,
                slot=slot,
                content=payload.content,
                updated_at=now,
            )
        )
    try:
        await db.commit()
    except IntegrityError as error:
        # Duas abas gravaram o primeiro rascunho ao mesmo tempo.
        raise changed_elsewhere from error
    return DraftVersion(version=None if payload.content is None else now)
