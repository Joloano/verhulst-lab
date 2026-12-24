import json
from datetime import datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

from app.core.errors import Invalid
from app.db.models import (
    Attachment,
    EquationKind,
    Exercise,
    NoticeKind,
    Role,
    Submission,
    SubmissionKind,
    User,
    Visibility,
)
from app.services.feed import FeedEntry

MAX_JSON_LENGTH = 10_000


def _blank_to_none(value: Any) -> Any:
    return None if isinstance(value, str) and not value.strip() else value


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
LongText = Annotated[str, StringConstraints(max_length=20_000)]
Latex = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
OptionalLatex = Annotated[Latex | None, BeforeValidator(_blank_to_none)]
OptionalId = Annotated[UUID | None, BeforeValidator(_blank_to_none)]
Email = Annotated[EmailStr, AfterValidator(str.lower)]
OptionalEmail = Annotated[Email | None, BeforeValidator(_blank_to_none)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Registration = Annotated[str, StringConstraints(max_length=40)]
NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=128)]
CurrentPassword = Annotated[str, StringConstraints(max_length=128)]


def json_object(text: str) -> dict[str, Any]:
    """Campo JSON enviado dentro de um formulário multipart."""
    if len(text) > MAX_JSON_LENGTH:
        raise Invalid("Parâmetros longos demais.")
    try:
        # NaN e Infinity não existem em JSON e seriam recusados pelo PostgreSQL.
        value = json.loads(text or "{}", parse_constant=lambda name: 1 / 0)
    except (ValueError, ZeroDivisionError, RecursionError) as error:
        raise Invalid("Parâmetros em formato inválido.") from error
    if not isinstance(value, dict):
        raise Invalid("Parâmetros em formato inválido.")
    return value


def is_field_study(params: dict[str, Any]) -> bool:
    """Calor e corda não têm equação ordinária: o estudo vai inteiro nos parâmetros."""
    field = params.get("field")
    return isinstance(field, dict) and field.get("model") in ("heat", "wave")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegisterIn(BaseModel):
    name: Name
    registration: Registration
    email: OptionalEmail = None
    password: NewPassword
    role: Role
    professor_code: Annotated[str, StringConstraints(max_length=128)] = ""


class SignupOut(BaseModel):
    professor_code_required: bool


class LoginIn(BaseModel):
    """`login` é o SIAPE, a matrícula ou o e-mail."""

    login: Annotated[str, StringConstraints(max_length=254)]
    password: CurrentPassword


class PasswordResetRequest(BaseModel):
    login: Annotated[str, StringConstraints(max_length=254)]


class PasswordResetIn(BaseModel):
    token: Annotated[str, StringConstraints(max_length=128)]
    new_password: NewPassword


class PasswordResetOut(BaseModel):
    available: bool


class PasswordProof(BaseModel):
    current_password: CurrentPassword


class PasswordIn(PasswordProof):
    new_password: NewPassword


class AccountPatch(PasswordProof):
    name: Name
    registration: Registration
    email: OptionalEmail = None


class TokensOut(BaseModel):
    """O token de renovação não aparece aqui: ele vai em cookie HttpOnly."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105


class UserOut(Out):
    id: UUID
    name: str
    registration: str | None
    email: str | None
    role: Role
    must_change_password: bool
    created_by_id: UUID | None
    muted_notices: list[NoticeKind]


class NoticesIn(BaseModel):
    # Os avisos por e-mail que a pessoa não quer.
    muted: list[NoticeKind]


class StudentIn(BaseModel):
    name: Name
    registration: Registration
    email: OptionalEmail = None


class StudentPatch(BaseModel):
    name: Name | None = None
    registration: Registration | None = None
    email: OptionalEmail = None


class StudentOut(BaseModel):
    id: UUID
    name: str
    registration: str | None
    email: str | None
    # Verdadeiro se este professor criou a conta e, portanto, pode alterá-la.
    managed: bool
    must_change_password: bool


class TemporaryPasswordOut(BaseModel):
    """A senha só aparece nesta resposta; no banco fica apenas o hash."""

    temporary_password: str


class StudentCreatedOut(TemporaryPasswordOut):
    student: StudentOut


class StudentRemovedOut(BaseModel):
    account_deleted: bool


class AuthorOut(Out):
    id: UUID
    name: str
    role: Role


class ClassroomIn(BaseModel):
    title: Title
    description: LongText = ""


class ClassroomPatch(BaseModel):
    title: Title | None = None
    description: LongText | None = None
    # Arquivada, a turma fica só para leitura.
    archived: bool | None = None


class JoinIn(BaseModel):
    invite_code: Annotated[
        str, StringConstraints(strip_whitespace=True, to_upper=True, max_length=12)
    ]


class ClassroomOut(Out):
    id: UUID
    title: str
    description: str
    invite_code: str
    professor: AuthorOut
    archived_at: datetime | None


class RoundIn(BaseModel):
    title: Title
    focus: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    deadline: AwareDatetime
    meeting_at: AwareDatetime | None = None
    meeting_place: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


class RoundUpdate(RoundIn):
    # Encerra a rodada. Sem isto, uma rodada aberta recusa um prazo que já passou.
    closes: bool = False


class RoundRef(Out):
    id: UUID
    title: str
    deadline: datetime
    is_open: bool


class ExercisePatch(BaseModel):
    round_id: UUID | None = None
    title: Title | None = None
    statement_md: LongText | None = None
    canonical_latex: OptionalLatex = None
    default_params: dict[str, Any] | None = None
    shares_model: bool | None = None


class AttachmentOut(Out):
    id: UUID
    original_filename: str
    mime_type: str
    size_bytes: int
    page_count: int | None


class ExerciseOut(BaseModel):
    type: Literal["EXERCISE"] = "EXERCISE"
    id: UUID
    classroom_id: UUID
    author: AuthorOut
    title: str
    statement_md: str
    canonical_latex: str | None
    default_params: dict[str, Any]
    # Há uma equação que só o professor vê. Para o aluno, ela e os valores nem são enviados.
    model_hidden: bool
    round: RoundRef | None
    attachments: list[AttachmentOut]
    created_at: datetime


class SubmissionOut(BaseModel):
    type: Literal["SUBMISSION"] = "SUBMISSION"
    id: UUID
    classroom_id: UUID
    exercise_id: UUID | None
    author: AuthorOut
    kind: SubmissionKind
    title: str
    steps_md: str
    theory_md: str
    equation_latex: str | None
    params_json: dict[str, Any]
    visibility: Visibility
    # Enquanto preenchido, só o autor e o professor veem o envio.
    sealed_until: datetime | None
    # Entrega de rodada encerrada, que não muda mais.
    locked: bool
    attachments: list[AttachmentOut]
    comment_count: int
    created_at: datetime
    edited_at: datetime | None


class FeedOut(BaseModel):
    items: list[Annotated[ExerciseOut | SubmissionOut, Field(discriminator="type")]]
    next_cursor: str | None


class DeliveryOut(BaseModel):
    submission_id: UUID
    exercise_id: UUID
    author: AuthorOut
    title: str
    kind: SubmissionKind
    # Se foi feita no Estúdio, é lá que se corrige.
    from_studio: bool
    # Da última correção, se houve.
    delivered_at: datetime
    late: bool


class RoundOut(RoundRef):
    focus: str
    meeting_at: datetime | None
    meeting_place: str
    exercises: list[ExerciseOut]
    deliveries: list[DeliveryOut]


class RoundsOut(BaseModel):
    rounds: list[RoundOut]
    # Só para o professor, que precisa saber quem ainda não entregou.
    students: list[AuthorOut]


class CommentIn(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class MessageOut(Out):
    id: UUID
    author_id: UUID
    body: str
    created_at: datetime
    read_at: datetime | None


class MessageChanges(Out):
    items: list[MessageOut]
    # Vai em `since` na próxima consulta, que então traz só o que mudou.
    as_of: datetime


class MessagePage(MessageChanges):
    has_earlier: bool


class ConversationOut(Out):
    student: AuthorOut
    unread: int
    last_at: datetime | None
    awaiting_reply: bool


NotebookSection = Literal[
    "abstract",
    "keywords",
    "introduction",
    "theory",
    "methods",
    "development",
    "results",
    "conclusion",
]


Reference = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=800)]


class NotebookFigure(BaseModel):
    graph_id: UUID
    caption: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


class Person(BaseModel):
    """Quem assina ou orienta o trabalho. O caderno é salvo enquanto se escreve, até sem o nome."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    institution: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)] = ""


class NotebookContent(BaseModel):
    # Em ordem. Vazio, o trabalho sai com o nome da conta.
    authors: Annotated[list[Person], Field(max_length=12)] = []
    advisors: Annotated[list[Person], Field(max_length=3)] = []
    sections: dict[NotebookSection, LongText] = {}
    references: Annotated[
        list[
            Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=800)]
        ],
        Field(max_length=80),
    ] = []
    figures: Annotated[list[NotebookFigure], Field(max_length=20)] = []


class NotebookTitle(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class NotebookNew(NotebookTitle):
    # Turma cujo professor poderá lê-lo, se o autor compartilhar.
    classroom_id: UUID | None = None


class NotebookIn(NotebookTitle):
    content: NotebookContent
    shared: bool
    # Versão que a tela tinha; outra aba pode ter salvado depois.
    base: datetime


class FeedbackIn(BaseModel):
    feedback: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]


class ClassroomRef(Out):
    id: UUID
    title: str


class NotebookRef(Out):
    id: UUID
    title: str
    author: AuthorOut
    # Nulo se a turma foi excluída ou se o caderno nasceu fora de uma.
    classroom: ClassroomRef | None
    shared: bool
    updated_at: datetime
    # Nulo enquanto o professor não escreveu.
    feedback_at: datetime | None
    # O autor ainda não abriu a devolutiva.
    feedback_unread: bool
    # O autor gravou depois da devolutiva.
    changed_since_feedback: bool


class NotebookOut(NotebookRef):
    content: NotebookContent
    # Nome de cada gráfico usado como figura, que pode já ter sido excluído.
    figure_titles: dict[UUID, str]
    feedback: str


class CommentOut(Out):
    id: UUID
    author: AuthorOut
    body: str
    created_at: datetime


class CropRect(BaseModel):
    """Recorte relativo à página, com a origem no canto superior esquerdo."""

    x: float = Field(ge=0, le=1, allow_inf_nan=False)
    y: float = Field(ge=0, le=1, allow_inf_nan=False)
    w: float = Field(gt=0, le=1, allow_inf_nan=False)
    h: float = Field(gt=0, le=1, allow_inf_nan=False)

    @model_validator(mode="after")
    def _inside_page(self) -> Self:
        if self.x + self.w > 1 + 1e-6 or self.y + self.h > 1 + 1e-6:
            raise ValueError("O recorte ultrapassa a página")
        return self


class GraphOut(Out):
    id: UUID
    classroom_id: UUID
    author: AuthorOut
    exercise_id: UUID | None
    exercise_title: str | None
    source_attachment_id: UUID | None
    source_page_number: int | None
    crop_rect: CropRect | None
    raw_ocr_latex: str | None
    confirmed_latex: str
    equation_type: EquationKind
    rhs_expression: str
    params_json: dict[str, Any]
    view_config_json: dict[str, Any]
    title: str
    private: bool
    created_at: datetime


# Escala do gráfico e estudos de calor e de corda, que não têm equação a descobrir. O resto dos
# parâmetros são valores do modelo: sem a equação, entregariam parte da resposta.
PARAMS_WITHOUT_MODEL = frozenset({"dt", "tMax", "field"})


def exercise_out(exercise: Exercise, attachments: list[Attachment], viewer: User) -> ExerciseOut:
    hidden = exercise.canonical_latex is not None and not exercise.shares_model
    # Só o professor da turma cria exercícios.
    sees_model = exercise.author_id == viewer.id or exercise.shares_model
    latex = exercise.canonical_latex if sees_model else None
    params = {
        name: value
        for name, value in exercise.default_params.items()
        if latex is not None or name in PARAMS_WITHOUT_MODEL
    }
    return ExerciseOut(
        id=exercise.id,
        classroom_id=exercise.classroom_id,
        author=AuthorOut.model_validate(exercise.author),
        title=exercise.title,
        statement_md=exercise.statement_md,
        canonical_latex=latex,
        default_params=params,
        model_hidden=hidden,
        round=RoundRef.model_validate(exercise.round) if exercise.round else None,
        attachments=[AttachmentOut.model_validate(a) for a in attachments],
        created_at=exercise.created_at,
    )


def submission_out(
    submission: Submission, attachments: list[Attachment], comment_count: int = 0
) -> SubmissionOut:
    return SubmissionOut(
        id=submission.id,
        classroom_id=submission.classroom_id,
        exercise_id=submission.exercise_id,
        author=AuthorOut.model_validate(submission.author),
        kind=submission.kind,
        title=submission.title,
        steps_md=submission.steps_md,
        theory_md=submission.theory_md,
        equation_latex=submission.equation_latex,
        params_json=submission.params_json,
        visibility=submission.visibility,
        sealed_until=submission.sealed_until,
        locked=submission.locked,
        attachments=[AttachmentOut.model_validate(a) for a in attachments],
        comment_count=comment_count,
        created_at=submission.created_at,
        edited_at=submission.edited_at,
    )


def feed_item(entry: FeedEntry, viewer: User) -> ExerciseOut | SubmissionOut:
    if isinstance(entry.item, Exercise):
        return exercise_out(entry.item, entry.attachments, viewer)
    return submission_out(entry.item, entry.attachments, entry.comment_count)
