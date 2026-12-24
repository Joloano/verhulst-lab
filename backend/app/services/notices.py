"""Avisos por e-mail aos alunos: rodada aberta, véspera do prazo, dúvida respondida e devolutiva.

De tempos em tempos, um ciclo procura o que já devia ter sido avisado e ainda não foi. As mensagens
dizem o que há de novo e onde ver, nunca o conteúdo: o e-mail pode ser lido por outra pessoa.
"""

import asyncio
import smtplib
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import (
    ColumnElement,
    DateTime,
    String,
    delete,
    exists,
    func,
    select,
    type_coerce,
)
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import audit
from app.core.config import Settings
from app.db.models import (
    Classroom,
    ClassroomMember,
    Exercise,
    Message,
    Notebook,
    NoticeKind,
    Role,
    Round,
    SentNotice,
    Submission,
    User,
)
from app.services.email import EmailSender

# O que passou disto sem aviso, como em uma parada longa do servidor, já não é novidade.
RECENT = timedelta(days=7)
EVE = timedelta(hours=24)
# Trava do PostgreSQL: com mais de um processo da API, só um envia.
CYCLE_LOCK = 5_628_001

# As consultas só trazem linhas em que estes campos estão preenchidos.
EMAIL = type_coerce(User.email, String)
WRITTEN_AT = type_coerce(Notebook.feedback_at, DateTime(timezone=True))


@dataclass(frozen=True)
class Notice:
    user_id: UUID
    email: str
    kind: NoticeKind
    # O que está sendo avisado: o mesmo assunto não sai duas vezes para a mesma pessoa.
    subject: str
    title: str
    text: str
    # Onde ver, depois do `#` do endereço.
    place: str


def _receives(kind: NoticeKind) -> ColumnElement[bool]:
    return (
        (User.role == Role.STUDENT)
        & User.email.is_not(None)
        & User.deleted_at.is_(None)
        & ~User.muted_notices.contains([kind.value])
    )


def _count(number: int, one: str, many: str) -> str:
    return f"{number} {one if number == 1 else many}"


def _line(text: str) -> str:
    """Um título com quebra de linha não pode criar outro cabeçalho no e-mail."""
    return " ".join(text.split())


def _moment(moment: datetime, zone: ZoneInfo) -> str:
    return f"{moment.astimezone(zone):%d/%m/%Y, às %Hh%M}"


async def _new_rounds(
    db: AsyncSession, now: datetime, settled: datetime, zone: ZoneInfo
) -> AsyncIterator[Notice]:
    problems = (
        select(func.count())
        .select_from(Exercise)
        .where(Exercise.round_id == Round.id)
        .scalar_subquery()
    )
    rows = await db.execute(
        select(User.id, EMAIL, Classroom.id, Classroom.title, Round, problems)
        .select_from(Round)
        .join(Classroom, Classroom.id == Round.classroom_id)
        .join(ClassroomMember, ClassroomMember.classroom_id == Classroom.id)
        .join(User, User.id == ClassroomMember.user_id)
        .where(
            Classroom.archived_at.is_(None),
            Round.deadline > now,
            Round.created_at.between(now - RECENT, settled),
            problems > 0,
            _receives(NoticeKind.ROUND),
        )
    )
    for user_id, email, classroom_id, classroom, item, count in rows:
        yield Notice(
            user_id=user_id,
            email=email,
            kind=NoticeKind.ROUND,
            subject=str(item.id),
            title=f"Nova rodada em {_line(classroom)}",
            text=(
                f"{_line(item.title)} está aberta em {_line(classroom)}, com "
                f"{_count(count, 'problema', 'problemas')}.\n"
                f"O prazo termina em {_moment(item.deadline, zone)}."
            ),
            place=f"rodadas/{classroom_id}",
        )


async def _deadlines(db: AsyncSession, now: datetime, zone: ZoneInfo) -> AsyncIterator[Notice]:
    delivered = exists(
        select(Submission.id)
        .where(Submission.exercise_id == Exercise.id, Submission.author_id == User.id)
        # Sem isto, bastaria um colega ter entregado.
        .correlate(Exercise, User)
    )
    missing = (
        select(func.count())
        .select_from(Exercise)
        .where(Exercise.round_id == Round.id, ~delivered)
        .correlate(Round, User)
        .scalar_subquery()
    )
    rows = await db.execute(
        select(User.id, EMAIL, Classroom.id, Classroom.title, Round, missing)
        .select_from(Round)
        .join(Classroom, Classroom.id == Round.classroom_id)
        .join(ClassroomMember, ClassroomMember.classroom_id == Classroom.id)
        .join(User, User.id == ClassroomMember.user_id)
        .where(
            Classroom.archived_at.is_(None),
            Round.deadline > now,
            Round.deadline <= now + EVE,
            # Em uma rodada mais curta que isto, o aviso de abertura já traz o prazo.
            Round.created_at <= Round.deadline - EVE,
            missing > 0,
            _receives(NoticeKind.DEADLINE),
        )
    )
    for user_id, email, classroom_id, classroom, item, count in rows:
        yield Notice(
            user_id=user_id,
            email=email,
            kind=NoticeKind.DEADLINE,
            # Um prazo adiado tem outra véspera.
            subject=f"{item.id} {item.deadline.isoformat()}",
            title=f"Prazo perto do fim em {_line(classroom)}",
            text=(
                f"Você ainda não entregou {_count(count, 'problema', 'problemas')} de "
                f"{_line(item.title)}, em {_line(classroom)}.\n"
                f"O prazo termina em {_moment(item.deadline, zone)}."
            ),
            place=f"rodadas/{classroom_id}",
        )


async def _replies(db: AsyncSession, now: datetime, settled: datetime) -> AsyncIterator[Notice]:
    # Uma vez por leva de respostas: só há outro aviso depois que o aluno ler.
    first = func.min(Message.created_at)
    rows = await db.execute(
        select(User.id, EMAIL, Classroom.id, Classroom.title, first)
        .select_from(Message)
        .join(Classroom, Classroom.id == Message.classroom_id)
        .join(User, User.id == Message.student_id)
        .join(
            ClassroomMember,
            (ClassroomMember.classroom_id == Classroom.id) & (ClassroomMember.user_id == User.id),
        )
        .where(
            Classroom.archived_at.is_(None),
            Message.author_id != Message.student_id,
            Message.read_at.is_(None),
            _receives(NoticeKind.REPLY),
        )
        .group_by(User.id, User.email, Classroom.id, Classroom.title)
        .having(first.between(now - RECENT, settled))
    )
    for user_id, email, classroom_id, classroom, since in rows:
        yield Notice(
            user_id=user_id,
            email=email,
            kind=NoticeKind.REPLY,
            subject=f"{classroom_id} {since.isoformat()}",
            title=f"Resposta do professor em {_line(classroom)}",
            text=(
                f"O professor escreveu para você no espaço de dúvidas de {_line(classroom)}.\n"
                "A conversa é particular, por isso a mensagem não vem neste e-mail."
            ),
            place=f"duvidas/{classroom_id}",
        )


async def _feedbacks(db: AsyncSession, now: datetime, settled: datetime) -> AsyncIterator[Notice]:
    unread = Notebook.feedback_seen_at.is_(None) | (
        Notebook.feedback_seen_at < Notebook.feedback_at
    )
    rows = await db.execute(
        select(User.id, EMAIL, Notebook.id, WRITTEN_AT)
        .select_from(Notebook)
        .join(User, User.id == Notebook.author_id)
        .where(
            Notebook.feedback_at.between(now - RECENT, settled),
            unread,
            _receives(NoticeKind.FEEDBACK),
        )
    )
    for user_id, email, notebook_id, written_at in rows:
        yield Notice(
            user_id=user_id,
            email=email,
            kind=NoticeKind.FEEDBACK,
            subject=f"{notebook_id} {written_at.isoformat()}",
            title="Nova devolutiva no seu caderno de pesquisa",
            text=(
                "O professor escreveu uma devolutiva em um dos seus cadernos de pesquisa.\n"
                "Ela não vem neste e-mail: abra o caderno para ler."
            ),
            place="caderno",
        )


async def due_notices(db: AsyncSession, settings: Settings, now: datetime) -> list[Notice]:
    """O que já devia ter sido avisado e ainda não foi."""
    zone = ZoneInfo(settings.timezone)
    # Dá tempo de o professor terminar a rodada e de quem está com a tela aberta ler antes.
    settled = now - timedelta(minutes=settings.notice_delay_minutes)
    await db.execute(delete(SentNotice).where(SentNotice.sent_at < now - 2 * RECENT))
    sent = {(row.user_id, row.kind, row.subject) for row in await db.scalars(select(SentNotice))}
    sources = (
        _new_rounds(db, now, settled, zone),
        _deadlines(db, now, zone),
        _replies(db, now, settled),
        _feedbacks(db, now, settled),
    )
    found = [notice for source in sources async for notice in source]
    return [n for n in found if (n.user_id, n.kind.value, n.subject) not in sent]


def _body(notice: Notice, public_url: str) -> str:
    return (
        f"{notice.text}\n\n"
        f"Abra o Verhulst Lab:\n{public_url.rstrip('/')}/#{notice.place}\n\n"
        "Para escolher quais avisos receber, clique em Conta e em Avisos no sistema.\n"
    )


async def send_notices(
    engine: AsyncEngine, sender: EmailSender, settings: Settings, now: datetime | None = None
) -> int:
    """Envia o que está pendente e devolve quantas mensagens saíram."""
    async with engine.begin() as cycle:
        # Liberada com o fim desta transação, mesmo se o processo cair.
        if not await cycle.scalar(select(func.pg_try_advisory_xact_lock(CYCLE_LOCK))):
            return 0
        async with AsyncSession(engine, expire_on_commit=False) as db:
            return await _send_all(db, sender, settings, now or datetime.now(UTC))


async def _send_all(
    db: AsyncSession, sender: EmailSender, settings: Settings, now: datetime
) -> int:
    sent = 0
    for notice in await due_notices(db, settings, now):
        # Registrado antes de sair: se o processo cair no meio, é melhor faltar um que repetir.
        record = SentNotice(
            user_id=notice.user_id, kind=notice.kind.value, subject=notice.subject, sent_at=now
        )
        db.add(record)
        await db.commit()
        try:
            await sender.send(notice.email, notice.title, _body(notice, settings.public_url))
        except smtplib.SMTPRecipientsRefused:
            # O endereço não existe ou recusa: insistir não muda nada.
            audit("notice.refused", user_id=notice.user_id, kind=notice.kind)
        except Exception as error:
            # O servidor de e-mail não respondeu: o próximo ciclo tenta de novo, a partir deste.
            await db.delete(record)
            await db.commit()
            audit("notice.send_failed", kind=notice.kind, error=type(error).__name__)
            break
        else:
            sent += 1
    # Também confirma a limpeza dos registros antigos, se nada saiu.
    await db.commit()
    return sent


async def watch_notices(engine: AsyncEngine, sender: EmailSender, settings: Settings) -> None:
    """Repete o ciclo enquanto a API estiver no ar."""
    while True:
        try:
            await send_notices(engine, sender, settings)
        except Exception as error:
            # Um ciclo com falha, como o banco fora do ar, não encerra os seguintes.
            audit("notice.cycle_failed", error=type(error).__name__)
        await asyncio.sleep(settings.notice_interval_seconds)
