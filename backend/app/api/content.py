"""Exercícios, envios, comentários e anexos."""

import asyncio
from typing import Annotated
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Form, Request, Response, UploadFile
from sqlalchemy import select

from app.api.deps import AppSettings, CurrentUser, Db, Storage
from app.api.schemas import (
    AttachmentOut,
    CommentIn,
    CommentOut,
    ExerciseOut,
    ExercisePatch,
    LongText,
    OptionalId,
    OptionalLatex,
    SubmissionOut,
    Title,
    exercise_out,
    json_object,
    submission_out,
)
from app.core.errors import Invalid
from app.db.models import (
    Comment,
    Exercise,
    OwnerType,
    Submission,
    SubmissionKind,
    Visibility,
)
from app.services.access import (
    check_exercise_in_classroom,
    member_classroom,
    owned_classroom,
    readable_attachment,
    readable_exercise,
    readable_submission,
)
from app.services.attachments import attachments_by_owner, commit_with_file
from app.services.math_parser import MathParseError, parse_equation
from app.services.uploads import validate_upload

router = APIRouter(tags=["content"])


async def check_latex(latex: str | None) -> None:
    if latex is None:
        return
    try:
        await asyncio.to_thread(parse_equation, latex)
    except MathParseError as error:
        raise Invalid(str(error)) from error


@router.post("/classrooms/{classroom_id}/exercises", status_code=201)
async def create_exercise(
    request: Request,
    classroom_id: UUID,
    user: CurrentUser,
    db: Db,
    storage: Storage,
    settings: AppSettings,
    title: Annotated[Title, Form()],
    statement_md: Annotated[LongText, Form()] = "",
    canonical_latex: Annotated[OptionalLatex, Form()] = None,
    default_params: Annotated[str, Form()] = "{}",
    file: Annotated[UploadFile | None, File()] = None,
) -> ExerciseOut:
    await owned_classroom(db, user, classroom_id)
    params = json_object(default_params)
    await check_latex(canonical_latex)
    if file:
        await request.app.state.upload_limiter.check(str(user.id))
    upload = await validate_upload(file, settings.max_upload_mb) if file else None
    exercise = Exercise(
        id=uuid4(),
        classroom_id=classroom_id,
        author=user,
        title=title,
        statement_md=statement_md,
        canonical_latex=canonical_latex,
        default_params=params,
    )
    db.add(exercise)
    attachments = await commit_with_file(
        db,
        storage,
        upload,
        owner_type=OwnerType.EXERCISE,
        owner_id=exercise.id,
        classroom_id=classroom_id,
    )
    await db.refresh(exercise, ["created_at"])
    return exercise_out(exercise, attachments)


@router.get("/exercises/{exercise_id}")
async def get_exercise(exercise_id: UUID, user: CurrentUser, db: Db) -> ExerciseOut:
    exercise = await readable_exercise(db, user, exercise_id)
    attachments = await attachments_by_owner(db, [exercise.id])
    return exercise_out(exercise, attachments.get(exercise.id, []))


@router.patch("/exercises/{exercise_id}")
async def update_exercise(
    exercise_id: UUID, payload: ExercisePatch, user: CurrentUser, db: Db
) -> ExerciseOut:
    exercise = await readable_exercise(db, user, exercise_id)
    await owned_classroom(db, user, exercise.classroom_id)
    changes = payload.model_dump(exclude_unset=True)
    await check_latex(changes.get("canonical_latex"))
    for field, value in changes.items():
        # Só a equação pode ser removida; nos demais campos, null significa "não mudar".
        if value is not None or field == "canonical_latex":
            setattr(exercise, field, value)
    await db.commit()
    attachments = await attachments_by_owner(db, [exercise.id])
    return exercise_out(exercise, attachments.get(exercise.id, []))


@router.post("/classrooms/{classroom_id}/submissions", status_code=201)
async def create_submission(
    request: Request,
    classroom_id: UUID,
    user: CurrentUser,
    db: Db,
    storage: Storage,
    settings: AppSettings,
    kind: Annotated[SubmissionKind, Form()],
    title: Annotated[Title, Form()],
    exercise_id: Annotated[OptionalId, Form()] = None,
    steps_md: Annotated[LongText, Form()] = "",
    equation_latex: Annotated[OptionalLatex, Form()] = None,
    params_json: Annotated[str, Form()] = "{}",
    visibility: Annotated[Visibility, Form()] = Visibility.CLASS_FEED,
    file: Annotated[UploadFile | None, File()] = None,
) -> SubmissionOut:
    await member_classroom(db, user, classroom_id)
    await check_exercise_in_classroom(db, exercise_id, classroom_id)
    params = json_object(params_json)
    await check_latex(equation_latex)
    if file:
        await request.app.state.upload_limiter.check(str(user.id))
    upload = await validate_upload(file, settings.max_upload_mb) if file else None
    if kind == SubmissionKind.INTERACTIVE:
        if equation_latex is None:
            raise Invalid("Uma solução interativa precisa de uma equação.")
        if upload is not None:
            raise Invalid("Uma solução interativa não aceita arquivo.")
    elif upload is None:
        raise Invalid("Anexe o arquivo da solução.")
    elif (upload.mime_type == "application/pdf") != (kind == SubmissionKind.PDF):
        raise Invalid("O tipo do envio não corresponde ao arquivo.")
    submission = Submission(
        id=uuid4(),
        exercise_id=exercise_id,
        classroom_id=classroom_id,
        author=user,
        kind=kind,
        title=title,
        steps_md=steps_md,
        equation_latex=equation_latex,
        params_json=params,
        visibility=visibility,
    )
    db.add(submission)
    attachments = await commit_with_file(
        db,
        storage,
        upload,
        owner_type=OwnerType.SUBMISSION,
        owner_id=submission.id,
        classroom_id=classroom_id,
    )
    await db.refresh(submission, ["created_at"])
    return submission_out(submission, attachments)


@router.get("/submissions/{submission_id}/comments")
async def list_comments(submission_id: UUID, user: CurrentUser, db: Db) -> list[CommentOut]:
    await readable_submission(db, user, submission_id)
    query = (
        select(Comment).where(Comment.submission_id == submission_id).order_by(Comment.created_at)
    )
    return [CommentOut.model_validate(c) for c in await db.scalars(query)]


@router.post("/submissions/{submission_id}/comments", status_code=201)
async def add_comment(
    submission_id: UUID, payload: CommentIn, user: CurrentUser, db: Db
) -> CommentOut:
    await readable_submission(db, user, submission_id)
    comment = Comment(submission_id=submission_id, author=user, body=payload.body)
    db.add(comment)
    await db.commit()
    await db.refresh(comment, ["created_at"])
    return CommentOut.model_validate(comment)


@router.get("/attachments/{attachment_id}")
async def get_attachment(attachment_id: UUID, user: CurrentUser, db: Db) -> AttachmentOut:
    return AttachmentOut.model_validate(await readable_attachment(db, user, attachment_id))


@router.get("/attachments/{attachment_id}/file")
async def attachment_file(
    attachment_id: UUID, user: CurrentUser, db: Db, storage: Storage
) -> Response:
    attachment = await readable_attachment(db, user, attachment_id)
    filename = quote(attachment.original_filename)
    return Response(
        content=await storage.read(attachment.storage_key),
        media_type=attachment.mime_type,
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{filename}",
            "Cache-Control": "private, max-age=3600",
        },
    )
