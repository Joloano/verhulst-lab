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
from app.core.audit import audit
from app.core.errors import Invalid, NotFound
from app.db.models import (
    Comment,
    Exercise,
    OwnerType,
    Submission,
    SubmissionKind,
    Visibility,
)
from app.services.access import (
    check_author_or_professor,
    check_exercise_in_classroom,
    check_round_in_classroom,
    member_classroom,
    owned_classroom,
    readable_attachment,
    readable_exercise,
    readable_submission,
)
from app.services.attachments import attachments_by_owner, commit_with_file
from app.services.feed import comment_counts
from app.services.math_parser import MathParseError, parse_equation
from app.services.removal import delete_exercise, delete_submissions
from app.services.storage import delete_files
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
    round_id: Annotated[OptionalId, Form()] = None,
    default_params: Annotated[str, Form()] = "{}",
    shares_model: Annotated[bool, Form()] = False,
    file: Annotated[UploadFile | None, File()] = None,
) -> ExerciseOut:
    await owned_classroom(db, user, classroom_id)
    await check_round_in_classroom(db, round_id, classroom_id)
    params = json_object(default_params)
    await check_latex(canonical_latex)
    if file:
        await request.app.state.upload_limiter.check(str(user.id))
    upload = await validate_upload(file, settings.max_upload_mb) if file else None
    exercise = Exercise(
        id=uuid4(),
        classroom_id=classroom_id,
        author=user,
        round_id=round_id,
        title=title,
        statement_md=statement_md,
        canonical_latex=canonical_latex,
        default_params=params,
        shares_model=shares_model,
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
    await db.refresh(exercise, ["created_at", "round"])
    return exercise_out(exercise, attachments, user)


@router.get("/exercises/{exercise_id}")
async def get_exercise(exercise_id: UUID, user: CurrentUser, db: Db) -> ExerciseOut:
    exercise = await readable_exercise(db, user, exercise_id)
    attachments = await attachments_by_owner(db, [exercise.id])
    return exercise_out(exercise, attachments.get(exercise.id, []), user)


@router.patch("/exercises/{exercise_id}")
async def update_exercise(
    exercise_id: UUID, payload: ExercisePatch, user: CurrentUser, db: Db
) -> ExerciseOut:
    exercise = await readable_exercise(db, user, exercise_id)
    await owned_classroom(db, user, exercise.classroom_id)
    changes = payload.model_dump(exclude_unset=True)
    await check_latex(changes.get("canonical_latex"))
    await check_round_in_classroom(db, changes.get("round_id"), exercise.classroom_id)
    for field, value in changes.items():
        # Só a equação e a rodada podem ser removidas; nos demais, null significa "não mudar".
        if value is not None or field in ("canonical_latex", "round_id"):
            setattr(exercise, field, value)
    await db.commit()
    await db.refresh(exercise, ["round"])
    attachments = await attachments_by_owner(db, [exercise.id])
    return exercise_out(exercise, attachments.get(exercise.id, []), user)


@router.delete("/exercises/{exercise_id}", status_code=204)
async def remove_exercise(exercise_id: UUID, user: CurrentUser, db: Db, storage: Storage) -> None:
    """As soluções dos alunos ficam. As que estavam em sigilo passam a ser privadas."""
    exercise = await readable_exercise(db, user, exercise_id)
    await owned_classroom(db, user, exercise.classroom_id)
    files = await delete_exercise(db, exercise)
    await db.commit()
    audit("exercise.deleted", user_id=user.id, exercise_id=exercise_id)
    await delete_files(storage, files)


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
    theory_md: Annotated[LongText, Form()] = "",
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
        # Calor e corda não têm equação ordinária: o estudo vai inteiro nos parâmetros.
        if equation_latex is None and not isinstance(params.get("field"), dict):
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
        theory_md=theory_md,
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
    await db.refresh(submission, ["created_at", "exercise"])
    return submission_out(submission, attachments)


@router.get("/submissions/mine")
async def my_submissions(user: CurrentUser, db: Db) -> list[SubmissionOut]:
    """O que a pessoa já resolveu, em qualquer turma, para levar ao caderno."""
    query = (
        select(Submission)
        .where(Submission.author_id == user.id)
        .order_by(Submission.created_at.desc())
        .limit(100)
    )
    return [submission_out(submission, []) for submission in await db.scalars(query)]


@router.get("/submissions/{submission_id}")
async def get_submission(submission_id: UUID, user: CurrentUser, db: Db) -> SubmissionOut:
    submission = await readable_submission(db, user, submission_id)
    attachments = await attachments_by_owner(db, [submission.id])
    counts = await comment_counts(db, [submission.id])
    return submission_out(
        submission, attachments.get(submission.id, []), counts.get(submission.id, 0)
    )


@router.delete("/submissions/{submission_id}", status_code=204)
async def remove_submission(
    submission_id: UUID, user: CurrentUser, db: Db, storage: Storage
) -> None:
    submission = await readable_submission(db, user, submission_id)
    author_id = submission.author_id
    await check_author_or_professor(db, user, author_id, submission.classroom_id)
    files = await delete_submissions(db, Submission.id == submission_id)
    await db.commit()
    # Um aluno pode perguntar o que houve com a entrega dele.
    audit("submission.deleted", user_id=user.id, author_id=author_id, submission_id=submission_id)
    await delete_files(storage, files)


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


@router.delete("/comments/{comment_id}", status_code=204)
async def remove_comment(comment_id: UUID, user: CurrentUser, db: Db) -> None:
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise NotFound("Comentário não encontrado.")
    submission = await readable_submission(db, user, comment.submission_id)
    author_id = comment.author_id
    await check_author_or_professor(db, user, author_id, submission.classroom_id)
    await db.delete(comment)
    await db.commit()
    audit("comment.deleted", user_id=user.id, author_id=author_id, comment_id=comment_id)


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
