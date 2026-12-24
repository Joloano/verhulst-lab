import enum
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    String,
    Text,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Role(enum.StrEnum):
    PROFESSOR = "PROFESSOR"
    STUDENT = "STUDENT"


class SubmissionKind(enum.StrEnum):
    INTERACTIVE = "INTERACTIVE"
    PDF = "PDF"
    IMAGE = "IMAGE"


class Visibility(enum.StrEnum):
    CLASS_FEED = "CLASS_FEED"
    PRIVATE = "PRIVATE"


class OwnerType(enum.StrEnum):
    EXERCISE = "EXERCISE"
    SUBMISSION = "SUBMISSION"


class EquationKind(enum.StrEnum):
    ODE_1ST = "ODE_1ST"
    ODE_2ND = "ODE_2ND"
    EXPLICIT_FN = "EXPLICIT_FN"
    # Duas equações de primeira ordem.
    SYSTEM = "SYSTEM"
    # Calor em uma barra ou corda vibrante: o estudo inteiro está em `params_json["field"]`.
    PDE = "PDE"


class LessonPath(enum.StrEnum):
    """Percursos de aulas guiadas. O conteúdo fica no cliente, em `frontend/src/learn/`."""

    LOGISTIC = "logistica"
    DECAY = "decaimento"
    SPRING = "massa-mola"


class NoticeKind(enum.StrEnum):
    """Avisos por e-mail. Cada pessoa escolhe quais receber."""

    ROUND = "round"
    DEADLINE = "deadline"
    REPLY = "reply"
    FEEDBACK = "feedback"


class Identified:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class User(Identified, Base):
    __tablename__ = "users"

    name: Mapped[str] = mapped_column(String(120))
    # SIAPE do professor ou matrícula do aluno; nulo só em contas anteriores a este campo.
    registration: Mapped[str | None] = mapped_column(String(20), unique=True)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(Enum(Role, name="user_role"))
    # Professor que cadastrou o aluno; nulo em quem se cadastrou sozinho.
    created_by_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    must_change_password: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Aumentar invalida todos os tokens já emitidos.
    token_version: Mapped[int] = mapped_column(default=0, server_default="0")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Avisos que a pessoa não quer. Um tipo novo começa ligado para todos.
    muted_notices: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")


class SentNotice(Base):
    """Aviso que já saiu, para não ser repetido."""

    __tablename__ = "sent_notices"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(20), primary_key=True)
    subject: Mapped[str] = mapped_column(String(120), primary_key=True)
    sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp(), index=True
    )


class RefreshSession(Identified, Base):
    __tablename__ = "refresh_sessions"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Hash do token trocado por último, para reconhecer uma cópia dele.
    previous_hash: Mapped[str | None] = mapped_column(String(64), index=True)
    rotated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RateLimit(Base):
    """Tentativas na janela atual de cada limite."""

    __tablename__ = "rate_limits"

    # Hash do nome do limite com a chave.
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    hits: Mapped[int]
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class PasswordReset(Identified, Base):
    """Link de recuperação ainda não usado; some ao trocar a senha."""

    __tablename__ = "password_resets"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Hash da senha e do e-mail no momento do pedido.
    account_state: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Classroom(Identified, Base):
    __tablename__ = "classrooms"

    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    invite_code: Mapped[str] = mapped_column(String(12), unique=True)
    professor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    # O professor dita o ritmo: em cada percurso, as aulas de 1 até este número estão abertas.
    released_lessons: Mapped[dict[str, int]] = mapped_column(
        JSONB,
        default=lambda: {LessonPath.LOGISTIC.value: 1},
        server_default='{"logistica": 1}',
    )
    # Arquivada, fica só para leitura. Ainda dá para excluir o que há nela.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    professor: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class ClassroomMember(Base):
    """Inclui o professor dono, para que pertencer à turma seja uma única consulta."""

    __tablename__ = "classroom_members"

    classroom_id: Mapped[UUID] = mapped_column(
        ForeignKey("classrooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class Round(Identified, Base):
    """Problemas com o mesmo prazo. Até lá, ninguém vê a solução dos colegas."""

    __tablename__ = "rounds"

    classroom_id: Mapped[UUID] = mapped_column(
        ForeignKey("classrooms.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(160))
    # Parte da teoria que os problemas exercitam.
    focus: Mapped[str] = mapped_column(String(300), default="")
    deadline: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    meeting_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    meeting_place: Mapped[str] = mapped_column(String(300), default="")

    @property
    def is_open(self) -> bool:
        return self.deadline > datetime.now(UTC)


class Exercise(Identified, Base):
    __tablename__ = "exercises"
    __table_args__ = (Index("ix_exercises_feed", "classroom_id", "created_at"),)

    classroom_id: Mapped[UUID] = mapped_column(ForeignKey("classrooms.id", ondelete="CASCADE"))
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    round_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("rounds.id", ondelete="SET NULL"), index=True
    )
    title: Mapped[str] = mapped_column(String(160))
    statement_md: Mapped[str] = mapped_column(Text, default="")
    canonical_latex: Mapped[str | None] = mapped_column(Text)
    default_params: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    # Se a turma recebe a equação. Senão, chegar a ela faz parte do problema.
    shares_model: Mapped[bool] = mapped_column(default=False, server_default=false())

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    round: Mapped[Round | None] = relationship(lazy="joined")


class Submission(Identified, Base):
    __tablename__ = "submissions"
    __table_args__ = (Index("ix_submissions_feed", "classroom_id", "created_at"),)

    exercise_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("exercises.id", ondelete="SET NULL"), index=True
    )
    classroom_id: Mapped[UUID] = mapped_column(ForeignKey("classrooms.id", ondelete="CASCADE"))
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[SubmissionKind] = mapped_column(Enum(SubmissionKind, name="submission_kind"))
    title: Mapped[str] = mapped_column(String(160))
    steps_md: Mapped[str] = mapped_column(Text, default="")
    # Teoria que o aluno diz ter usado, em destaque na apresentação.
    theory_md: Mapped[str] = mapped_column(Text, default="", server_default="")
    equation_latex: Mapped[str | None] = mapped_column(Text)
    params_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    visibility: Mapped[Visibility] = mapped_column(
        Enum(Visibility, name="submission_visibility"), default=Visibility.CLASS_FEED
    )
    # Última correção feita pelo autor. Os comentários podem ser de antes dela.
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    exercise: Mapped[Exercise | None] = relationship(lazy="joined")

    @property
    def round(self) -> Round | None:
        return self.exercise.round if self.exercise else None

    @property
    def sealed_until(self) -> datetime | None:
        """Prazo da rodada, enquanto os colegas ainda não podem ver o envio."""
        return self.round.deadline if self.round and self.round.is_open else None

    @property
    def delivered_at(self) -> datetime:
        return self.edited_at or self.created_at

    @property
    def locked(self) -> bool:
        """Entrega de uma rodada encerrada: os colegas já a viram, e ela não muda mais.

        A do professor pode mudar: só ele cria exercícios, e o que publica não é entrega.
        """
        if self.exercise is None or self.exercise.round is None:
            return False
        return not self.exercise.round.is_open and self.author_id != self.exercise.author_id


class Attachment(Identified, Base):
    __tablename__ = "attachments"
    __table_args__ = (Index("ix_attachments_owner", "owner_type", "owner_id"),)

    owner_type: Mapped[OwnerType] = mapped_column(Enum(OwnerType, name="attachment_owner"))
    owner_id: Mapped[UUID]
    classroom_id: Mapped[UUID] = mapped_column(ForeignKey("classrooms.id", ondelete="CASCADE"))
    original_filename: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int]
    page_count: Mapped[int | None]


# Sem COALESCE, uma chave ausente em `crop_rect` resultaria em NULL, que o CHECK aceita.
CROP_RECT_CHECK = """
source_attachment_id IS NULL OR COALESCE(
    source_page_number >= 1
    AND (crop_rect->>'x')::float8 BETWEEN 0 AND 1
    AND (crop_rect->>'y')::float8 BETWEEN 0 AND 1
    AND (crop_rect->>'w')::float8 > 0
    AND (crop_rect->>'h')::float8 > 0
    AND (crop_rect->>'x')::float8 + (crop_rect->>'w')::float8 <= 1.000001
    AND (crop_rect->>'y')::float8 + (crop_rect->>'h')::float8 <= 1.000001,
    false
)
"""


class SavedGraph(Identified, Base):
    __tablename__ = "saved_graphs"
    __table_args__ = (
        CheckConstraint(CROP_RECT_CHECK, name="crop_rect_normalized"),
        Index("ix_saved_graphs_classroom", "classroom_id", "created_at"),
    )

    classroom_id: Mapped[UUID] = mapped_column(ForeignKey("classrooms.id", ondelete="CASCADE"))
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    exercise_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("exercises.id", ondelete="SET NULL")
    )
    source_attachment_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("attachments.id", ondelete="SET NULL"), index=True
    )
    source_page_number: Mapped[int | None]
    crop_rect: Mapped[dict[str, float] | None] = mapped_column(JSONB(none_as_null=True))
    raw_ocr_latex: Mapped[str | None] = mapped_column(Text)
    confirmed_latex: Mapped[str] = mapped_column(Text)
    equation_type: Mapped[EquationKind] = mapped_column(Enum(EquationKind, name="equation_type"))
    rhs_expression: Mapped[str] = mapped_column(Text)
    params_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    view_config_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    snapshot_storage_key: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(String(160))
    # Só o autor e o professor o veem: nasceu de algo que a turma não via e que foi excluído.
    private: Mapped[bool] = mapped_column(default=False, server_default=false())

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    exercise: Mapped[Exercise | None] = relationship(lazy="joined")

    @property
    def exercise_title(self) -> str | None:
        return self.exercise.title if self.exercise else None


class ActivityResponse(Base):
    """Resposta de um aluno a uma etapa das aulas guiadas."""

    __tablename__ = "activity_responses"

    classroom_id: Mapped[UUID] = mapped_column(
        ForeignKey("classrooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    path: Mapped[str] = mapped_column(String(20), primary_key=True)
    lesson: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    step: Mapped[str] = mapped_column(String(40), primary_key=True)
    answer: Mapped[Any] = mapped_column(JSONB)
    solved: Mapped[bool]
    finished: Mapped[bool]
    first_try: Mapped[bool]
    attempts: Mapped[int]
    hints_used: Mapped[int]
    wrong_answers: Mapped[list[str]] = mapped_column(JSONB)
    feedback: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class Draft(Base):
    """Trabalho em andamento no Estúdio, visível só a quem o faz."""

    __tablename__ = "drafts"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    classroom_id: Mapped[UUID] = mapped_column(
        ForeignKey("classrooms.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    # De onde o trabalho partiu: um exercício, uma solução, um gráfico ou um estudo livre.
    slot: Mapped[str] = mapped_column(String(50), primary_key=True)
    # JSON da tela, guardado como chegou: só o Estúdio o interpreta.
    content: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )


class Comment(Identified, Base):
    __tablename__ = "comments"

    submission_id: Mapped[UUID] = mapped_column(
        ForeignKey("submissions.id", ondelete="CASCADE"), index=True
    )
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)


class Message(Identified, Base):
    """Conversa particular entre um aluno e o professor da turma."""

    __tablename__ = "messages"
    __table_args__ = (
        Index("ix_messages_conversation", "classroom_id", "student_id", "created_at"),
    )

    classroom_id: Mapped[UUID] = mapped_column(ForeignKey("classrooms.id", ondelete="CASCADE"))
    # De quem é a conversa, seja quem for o autor da mensagem.
    student_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)
    # Quando a outra pessoa abriu a conversa.
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NotebookImage(Base):
    """Gráfico escolhido como figura. Aponta para o arquivo, que dura mais que o gráfico."""

    __tablename__ = "notebook_images"

    notebook_id: Mapped[UUID] = mapped_column(
        ForeignKey("notebooks.id", ondelete="CASCADE"), primary_key=True
    )
    # Sem chave estrangeira: o gráfico pode ser excluído, sozinho ou com a turma.
    graph_id: Mapped[UUID] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(160))
    storage_key: Mapped[str] = mapped_column(Text, index=True)


class Notebook(Identified, Base):
    """Caderno de pesquisa: o trabalho que o acadêmico escreve a partir do que resolveu.

    É do autor: continua com ele fora da turma, e mesmo que ela seja excluída.
    """

    __tablename__ = "notebooks"

    # Turma cujo professor pode lê-lo, se o autor deixar.
    classroom_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("classrooms.id", ondelete="SET NULL"), index=True
    )
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    # Seções em Markdown, referências e figuras.
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # O professor só lê depois que o autor compartilha.
    shared: Mapped[bool] = mapped_column(default=False, server_default=false())
    feedback: Mapped[str] = mapped_column(Text, default="", server_default="")
    # Quando o professor escreveu a devolutiva e quando o autor a abriu.
    feedback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    feedback_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )

    author: Mapped[User] = relationship(lazy="joined", innerjoin=True)
    classroom: Mapped[Classroom | None] = relationship(lazy="joined")
    images: Mapped[list[NotebookImage]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def feedback_unread(self) -> bool:
        seen = self.feedback_seen_at
        return self.feedback_at is not None and (seen is None or seen < self.feedback_at)

    @property
    def changed_since_feedback(self) -> bool:
        return self.feedback_at is not None and self.updated_at > self.feedback_at
