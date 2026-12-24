"""Exercícios, envios, comentários e anexos."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile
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
from app.core.errors import Conflict, Forbidden, Invalid, NotFound
from app.db.models import (
    Comment,
    Exercise,
    OwnerType,
    Submission,
    SubmissionKind,
    User,
    Visibility,
)
from app.services.access import (
    check_author_or_professor,
    check_exercise_in_classroom,
    check_round_in_classroom,
    check_single_delivery,
    member_classroom,
    owned_classroom,
    readable_attachment,
    readable_exercise,
    readable_submission,
)
from app.services.attachments import attachments_by_owner, commit_with_files
from app.services.feed import comment_counts
from app.services.math_parser import MathParseError
from app.services.math_process import read_latex
from app.services.removal import (
    delete_exercise,
    delete_submission_files,
    delete_submissions,
)
from app.services.storage import delete_files
from app.services.uploads import ValidatedFile, validate_upload

router = APIRouter(tags=["content"])

MAX_PHOTOS = 10


async def check_latex(latex: str | None, user: User) -> None:
    if latex is None:
        return
    try:
        await read_latex(latex, user.id)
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
    await check_latex(canonical_latex, user)
    if file:
        await request.app.state.upload_limiter.check(str(user.id))
    files = [await validate_upload(file, settings.max_upload_mb)] if file else []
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
    attachments = await commit_with_files(
        db,
        storage,
        files,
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
    await check_latex(changes.get("canonical_latex"), user)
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


@dataclass
class SubmissionForm:
    """Conteúdo de um envio, novo ou corrigido."""

    kind: Annotated[SubmissionKind, Form()]
    title: Annotated[Title, Form()]
    steps_md: Annotated[LongText, Form()] = ""
    theory_md: Annotated[LongText, Form()] = ""
    equation_latex: Annotated[OptionalLatex, Form()] = None
    params_json: Annotated[str, Form()] = "{}"
    visibility: Annotated[Visibility, Form()] = Visibility.CLASS_FEED
    # Um PDF ou várias fotos, na ordem das páginas.
    file: Annotated[list[UploadFile] | None, File()] = None

    async def fields(self, user: User) -> dict[str, Any]:
        params = json_object(self.params_json)
        await check_latex(self.equation_latex, user)
        # Calor e corda não têm equação ordinária: o estudo vai inteiro nos parâmetros.
        has_study = self.equation_latex is not None or isinstance(params.get("field"), dict)
        if self.kind == SubmissionKind.INTERACTIVE and not has_study:
            raise Invalid("Uma solução interativa precisa de uma equação.")
        return {
            "kind": self.kind,
            "title": self.title,
            "steps_md": self.steps_md,
            "theory_md": self.theory_md,
            "equation_latex": self.equation_latex,
            "params_json": params,
            "visibility": self.visibility,
        }

    async def files(self, request: Request, user: User, max_mb: int) -> list[ValidatedFile]:
        uploads = self.file or []
        if not uploads:
            return []
        if self.kind == SubmissionKind.INTERACTIVE:
            raise Invalid("Uma solução interativa não aceita arquivo.")
        if self.kind == SubmissionKind.PDF and len(uploads) > 1:
            raise Invalid("Envie um PDF por vez.")
        if len(uploads) > MAX_PHOTOS:
            raise Invalid(f"Envie até {MAX_PHOTOS} fotos, ou junte-as em um PDF.")
        await request.app.state.upload_limiter.check(str(user.id))
        files = [await validate_upload(upload, max_mb) for upload in uploads]
        if any((f.mime_type == "application/pdf") != (self.kind == "PDF") for f in files):
            raise Invalid("O tipo do envio não corresponde ao arquivo.")
        return files


@router.post("/classrooms/{classroom_id}/submissions", status_code=201)
async def create_submission(
    request: Request,
    classroom_id: UUID,
    user: CurrentUser,
    db: Db,
    storage: Storage,
    settings: AppSettings,
    form: Annotated[SubmissionForm, Depends()],
    exercise_id: Annotated[OptionalId, Form()] = None,
) -> SubmissionOut:
    classroom = await member_classroom(db, user, classroom_id)
    exercise = await check_exercise_in_classroom(db, exercise_id, classroom_id)
    fields = await form.fields(user)
    files = await form.files(request, user, settings.max_upload_mb)
    if form.kind != SubmissionKind.INTERACTIVE and not files:
        raise Invalid("Anexe o arquivo da solução.")
    # O que o professor publica não é entrega: ele pode mostrar mais de uma solução.
    if exercise is not None and user.id != classroom.professor_id:
        await check_single_delivery(db, user, exercise)
    submission = Submission(
        id=uuid4(), exercise_id=exercise_id, classroom_id=classroom_id, author=user, **fields
    )
    db.add(submission)
    attachments = await commit_with_files(
        db,
        storage,
        files,
        owner_type=OwnerType.SUBMISSION,
        owner_id=submission.id,
        classroom_id=classroom_id,
    )
    await db.refresh(submission, ["created_at", "exercise"])
    return submission_out(submission, attachments)


@router.put("/submissions/{submission_id}")
async def correct_submission(
    request: Request,
    submission_id: UUID,
    user: CurrentUser,
    db: Db,
    storage: Storage,
    settings: AppSettings,
    form: Annotated[SubmissionForm, Depends()],
) -> SubmissionOut:
    """Troca o conteúdo pelo corrigido. Sem arquivo novo, os que já foram enviados continuam."""
    submission = await readable_submission(db, user, submission_id)
    if submission.author_id != user.id:
        raise Forbidden("Só quem enviou pode corrigir.")
    if submission.locked:
        raise Conflict("O prazo terminou, e a entrega não muda mais.")
    fields = await form.fields(user)
    files = await form.files(request, user, settings.max_upload_mb)
    current = (await attachments_by_owner(db, [submission_id])).get(submission_id, [])
    keeps = not files and form.kind == submission.kind
    if form.kind != SubmissionKind.INTERACTIVE and not files and not (keeps and current):
        raise Invalid("Anexe o arquivo da solução.")
    replaced = [] if keeps else await delete_submission_files(db, [submission])
    for name, value in fields.items():
        setattr(submission, name, value)
    submission.edited_at = datetime.now(UTC)
    attachments = await commit_with_files(
        db,
        storage,
        files,
        owner_type=OwnerType.SUBMISSION,
        owner_id=submission_id,
        classroom_id=submission.classroom_id,
    )
    await delete_files(storage, replaced)
    counts = await comment_counts(db, [submission_id])
    return submission_out(
        submission, current if keeps else attachments, counts.get(submission_id, 0)
    )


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
