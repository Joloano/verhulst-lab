from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Form, Request, Response, UploadFile
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AppSettings, CurrentUser, Db, Storage
from app.api.schemas import (
    CropRect,
    GraphOut,
    Latex,
    LongText,
    OptionalId,
    Title,
    is_field_study,
    json_object,
)
from app.core.errors import Forbidden, Invalid, NotFound
from app.db.models import (
    Attachment,
    Classroom,
    EquationKind,
    OwnerType,
    SavedGraph,
    Submission,
    User,
)
from app.services.access import (
    check_author_or_professor,
    check_exercise_in_classroom,
    member_classroom,
    readable_attachment,
    visible_graphs,
    visible_submissions,
)
from app.services.math_parser import MathParseError
from app.services.math_process import read_latex
from app.services.notebooks import unused_files
from app.services.storage import delete_files
from app.services.uploads import validate_upload

router = APIRouter(tags=["graphs"])


async def _anchor(
    db: AsyncSession,
    user: User,
    classroom_id: UUID,
    attachment_id: UUID | None,
    page: int | None,
    crop_rect: str,
) -> dict[str, float] | None:
    """Valida a âncora completa (anexo, página e recorte) ou exige que nada dela exista."""
    if attachment_id is None:
        if page is not None or crop_rect:
            raise Invalid("Um recorte precisa indicar o anexo de origem.")
        return None
    if page is None or not crop_rect:
        raise Invalid("Informe a página e a região do recorte.")
    attachment = await readable_attachment(db, user, attachment_id)
    if attachment.classroom_id != classroom_id:
        raise NotFound("Anexo não encontrado nesta turma.")
    if not 1 <= page <= (attachment.page_count or 1):
        raise Invalid("Página fora do documento.")
    try:
        return CropRect.model_validate(json_object(crop_rect)).model_dump()
    except ValidationError as error:
        raise Invalid("O recorte deve usar coordenadas entre 0 e 1.") from error


@router.post("/classrooms/{classroom_id}/graphs", status_code=201)
async def save_graph(
    request: Request,
    classroom_id: UUID,
    user: CurrentUser,
    db: Db,
    storage: Storage,
    settings: AppSettings,
    title: Annotated[Title, Form()],
    confirmed_latex: Annotated[Latex, Form()],
    snapshot: Annotated[UploadFile, File()],
    params_json: Annotated[str, Form()] = "{}",
    view_config_json: Annotated[str, Form()] = "{}",
    raw_ocr_latex: Annotated[LongText | None, Form()] = None,
    exercise_id: Annotated[OptionalId, Form()] = None,
    source_attachment_id: Annotated[OptionalId, Form()] = None,
    source_page_number: Annotated[int | None, Form()] = None,
    crop_rect: Annotated[str, Form()] = "",
) -> GraphOut:
    await member_classroom(db, user, classroom_id)
    await check_exercise_in_classroom(db, exercise_id, classroom_id)
    rect = await _anchor(
        db, user, classroom_id, source_attachment_id, source_page_number, crop_rect
    )
    params, view_config = json_object(params_json), json_object(view_config_json)
    equation_type, rhs_expression = EquationKind.PDE, ""
    if not is_field_study(params):
        try:
            # Tipo e expressão vêm do parser do servidor, não do cliente.
            parsed = await read_latex(confirmed_latex, user.id)
        except MathParseError as error:
            raise Invalid(str(error)) from error
        equation_type = EquationKind(parsed.equation_type)
        rhs_expression = parsed.rhs_expression
    await request.app.state.upload_limiter.check(str(user.id))
    image = await validate_upload(snapshot, settings.max_upload_mb)
    if image.mime_type != "image/png":
        raise Invalid("A miniatura do gráfico deve ser PNG.")

    key = f"{classroom_id}/graphs/{uuid4()}.png"
    graph = SavedGraph(
        classroom_id=classroom_id,
        author=user,
        exercise_id=exercise_id,
        source_attachment_id=source_attachment_id,
        source_page_number=source_page_number,
        crop_rect=rect,
        raw_ocr_latex=raw_ocr_latex,
        confirmed_latex=confirmed_latex,
        equation_type=equation_type,
        rhs_expression=rhs_expression,
        params_json=params,
        view_config_json=view_config,
        snapshot_storage_key=key,
        title=title,
    )
    db.add(graph)
    await storage.save(key, image.data, image.mime_type)
    try:
        await db.commit()
    except Exception:
        await storage.delete(key)
        raise
    await db.refresh(graph, ["created_at", "exercise"])
    return GraphOut.model_validate(graph)


async def _visible_graphs(
    db: AsyncSession, user: User, classroom: Classroom, attachment_id: UUID | None = None
) -> list[GraphOut]:
    """Omite gráficos ancorados em anexos de envios privados de outras pessoas."""
    hidden_sources = (
        select(Attachment.id)
        .join(Submission, Submission.id == Attachment.owner_id)
        .where(
            Attachment.owner_type == OwnerType.SUBMISSION,
            Submission.classroom_id == classroom.id,
            ~visible_submissions(user, classroom),
        )
    )
    query = select(SavedGraph).where(
        visible_graphs(user, classroom),
        SavedGraph.source_attachment_id.is_(None)
        | SavedGraph.source_attachment_id.not_in(hidden_sources),
    )
    if attachment_id is not None:
        query = query.where(SavedGraph.source_attachment_id == attachment_id)
    graphs = await db.scalars(query.order_by(SavedGraph.created_at.desc(), SavedGraph.id))
    return [GraphOut.model_validate(graph) for graph in graphs]


@router.get("/classrooms/{classroom_id}/graphs")
async def classroom_graphs(classroom_id: UUID, user: CurrentUser, db: Db) -> list[GraphOut]:
    classroom = await member_classroom(db, user, classroom_id)
    return await _visible_graphs(db, user, classroom)


@router.get("/attachments/{attachment_id}/graphs")
async def attachment_graphs(attachment_id: UUID, user: CurrentUser, db: Db) -> list[GraphOut]:
    attachment = await readable_attachment(db, user, attachment_id)
    classroom = await member_classroom(db, user, attachment.classroom_id)
    return await _visible_graphs(db, user, classroom, attachment.id)


async def _readable_graph(db: AsyncSession, user: User, graph_id: UUID) -> SavedGraph:
    graph = await db.get(SavedGraph, graph_id)
    if graph is None:
        raise NotFound("Gráfico não encontrado.")
    classroom = await member_classroom(db, user, graph.classroom_id)
    if graph.source_attachment_id is not None:
        await readable_attachment(db, user, graph.source_attachment_id)
    allowed = select(SavedGraph.id).where(
        SavedGraph.id == graph_id, visible_graphs(user, classroom)
    )
    if await db.scalar(allowed) is None:
        raise Forbidden(
            "Este gráfico é privado."
            if graph.private
            else "Este gráfico abre para a turma quando o prazo da rodada terminar."
        )
    return graph


@router.get("/graphs/mine")
async def my_graphs(user: CurrentUser, db: Db) -> list[GraphOut]:
    """O que a pessoa salvou, em qualquer turma, para usar como figura em um caderno."""
    query = (
        select(SavedGraph)
        .where(SavedGraph.author_id == user.id)
        .order_by(SavedGraph.created_at.desc(), SavedGraph.id)
        .limit(200)
    )
    return [GraphOut.model_validate(graph) for graph in await db.scalars(query)]


@router.get("/graphs/{graph_id}")
async def graph_detail(graph_id: UUID, user: CurrentUser, db: Db) -> GraphOut:
    graph = await _readable_graph(db, user, graph_id)
    return GraphOut.model_validate(graph)


@router.get("/graphs/{graph_id}/snapshot")
async def graph_snapshot(graph_id: UUID, user: CurrentUser, db: Db, storage: Storage) -> Response:
    graph = await _readable_graph(db, user, graph_id)
    return Response(
        content=await storage.read(graph.snapshot_storage_key),
        media_type="image/png",
        headers={
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.delete("/graphs/{graph_id}", status_code=204)
async def delete_graph(graph_id: UUID, user: CurrentUser, db: Db, storage: Storage) -> None:
    graph = await _readable_graph(db, user, graph_id)
    await check_author_or_professor(db, user, graph.author_id, graph.classroom_id)
    key = graph.snapshot_storage_key
    await db.delete(graph)
    # Um caderno pode usar este gráfico como figura, e então o arquivo fica.
    unused = await unused_files(db, [key])
    await db.commit()
    await delete_files(storage, unused)
