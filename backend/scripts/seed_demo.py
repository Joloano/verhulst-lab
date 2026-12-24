"""Cria a turma de demonstração. Uso, a partir de `backend/`: python -m scripts.seed_demo

Contas criadas (todas com a senha DEMO_PASSWORD):
professor, SIAPE 1234567; Ana, matrícula 20260001; Bruno, matrícula 20260002
"""

import asyncio
import io
import math
import sys
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen.canvas import Canvas
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import (
    ActivityResponse,
    Classroom,
    Exercise,
    LessonPath,
    OwnerType,
    Role,
    Round,
    Submission,
    SubmissionKind,
    User,
)
from app.services.attachments import commit_with_files
from app.services.classrooms import add_member, create_classroom
from app.services.storage import StorageService, build_storage
from app.services.uploads import ValidatedFile

DEMO_PASSWORD = "verhulst-demo"
LOGISTIC = r"\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)"
HARVEST = LOGISTIC + "-h"

EXERCISES: list[dict[str, Any]] = [
    {
        "title": "Peixes em um lago",
        "statement_md": (
            "Um lago comporta até $K=100$ mil peixes, com taxa intrínseca $r=0{,}5$ ao ano. "
            "A população inicial é $P(0)=10$ mil.\n\n"
            "1. Resolva a equação logística por separação de variáveis.\n"
            "2. Em que instante a população cresce mais rápido?\n"
            "3. Compare o erro de Euler com $dt=1$ e $dt=0{,}1$."
        ),
        "canonical_latex": LOGISTIC,
        "shares_model": True,
        "default_params": {"values": {"r": 0.5, "K": 100}, "y0": 10, "dt": 1, "tMax": 20},
    },
    {
        "title": "Pesca com cota constante",
        "statement_md": (
            "No mesmo lago, a pesca retira $h$ mil peixes por ano.\n\n"
            "1. Encontre os equilíbrios em função de $h$.\n"
            "2. Mostre que a população colapsa quando $h > rK/4$."
        ),
        "canonical_latex": HARVEST,
        "shares_model": True,
        "default_params": {"values": {"r": 0.5, "K": 100, "h": 8}, "y0": 40, "tMax": 40},
    },
    {
        "title": "Lista 1: modelos populacionais",
        "statement_md": "Abra o PDF, recorte cada equação e analise o gráfico correspondente.",
        "canonical_latex": None,
        "default_params": {},
    },
]


def _curve(shape: Callable[[float], float]) -> dict[str, list[float]]:
    """Previsão nos 41 instantes que a tela de desenho usa, de 0 a 20 anos."""
    return {"points": [round(shape(i / 2), 1) for i in range(41)]}


def lesson_responses(classroom: Classroom, ana: User, bruno: User) -> list[ActivityResponse]:
    """Primeira aula respondida, para o painel do professor não começar vazio."""

    def response(user: User, step: str, answer: Any, **changes: Any) -> ActivityResponse:
        values: dict[str, Any] = {
            "solved": True,
            "finished": True,
            "first_try": True,
            "attempts": 1,
            "hints_used": 0,
            "wrong_answers": [],
        }
        return ActivityResponse(
            classroom_id=classroom.id,
            user_id=user.id,
            path=LessonPath.LOGISTIC,
            lesson=1,
            step=step,
            answer=answer,
            **{**values, **changes},
        )

    prediction = {"solved": False, "first_try": False, "attempts": 0}
    slip = {"first_try": False, "attempts": 2, "hints_used": 1, "wrong_answers": ["0,5"]}
    return [
        response(ana, "previsao", _curve(lambda t: 10 + 6 * t), **prediction),
        response(bruno, "previsao", _curve(lambda t: 10 * math.exp(0.13 * t)), **prediction),
        response(ana, "taxa-10", {"value": 5}, **slip),
        response(bruno, "taxa-10", {"value": 5}, **slip),
        response(ana, "taxa-20", {"value": 10}),
        response(bruno, "taxa-20", {"value": 10}),
        response(ana, "derivada", {"option": 1}),
    ]


def _draw_fraction(page: Canvas, x: float, y: float, top: str, bottom: str) -> float:
    """Desenha uma fração e devolve a posição horizontal seguinte."""
    width = max(page.stringWidth(text) for text in (top, bottom)) + 6
    page.drawCentredString(x + width / 2, y + 9, top)
    page.drawCentredString(x + width / 2, y - 14, bottom)
    page.line(x, y + 4, x + width, y + 4)
    return x + width + 5


def build_exercise_sheet() -> bytes:
    buffer = io.BytesIO()
    page = Canvas(buffer, pagesize=A4)
    page.setTitle("Lista 1: modelos populacionais")
    page.setFont("Helvetica-Bold", 16)
    page.drawString(60, 770, "Lista 1: modelos populacionais")

    def exercise(y: float, text: str, tail: str) -> None:
        page.setFont("Helvetica", 11)
        page.drawString(60, y, text)
        page.setFont("Times-Italic", 18)
        x = _draw_fraction(page, 90, y - 50, "dP", "dt")
        page.drawString(x, y - 50, "= rP (1 -")
        x = _draw_fraction(page, x + page.stringWidth("= rP (1 -") + 5, y - 50, "P", "K")
        page.drawString(x, y - 50, f"){tail}")

    exercise(720, "1. Resolva a equação logística e identifique seus equilíbrios:", "")
    exercise(590, "2. Determine o valor crítico da colheita h:", " - h")
    page.showPage()
    page.setFont("Helvetica", 11)
    page.drawString(60, 770, "3. Esboce o campo de direções do modelo de Gompertz:")
    page.setFont("Times-Italic", 18)
    x = _draw_fraction(page, 90, 715, "dP", "dt")
    page.drawString(x, 715, "= rP ln(")
    x = _draw_fraction(page, x + page.stringWidth("= rP ln(") + 5, 715, "K", "P")
    page.drawString(x, 715, ")")
    page.save()
    return buffer.getvalue()


async def seed(db: AsyncSession, storage: StorageService) -> str | None:
    """Devolve o código da turma, ou `None` se a demonstração já existir."""
    if await db.scalar(select(User.id).where(User.email == "professor@demo.example.com")):
        return None
    password_hash = hash_password(DEMO_PASSWORD)

    def user(name: str, email: str, registration: str, role: Role) -> User:
        return User(
            name=name,
            email=f"{email}@demo.example.com",
            registration=registration,
            role=role,
            password_hash=password_hash,
        )

    professor = user("Helena Duarte", "professor", "1234567", Role.PROFESSOR)
    students = [
        user("Ana Lima", "ana", "20260001", Role.STUDENT),
        user("Bruno Reis", "bruno", "20260002", Role.STUDENT),
    ]
    db.add(professor)
    await db.flush()
    for student in students:
        student.created_by_id = professor.id
    db.add_all(students)
    await db.flush()
    classroom = await create_classroom(
        db, professor, "Equações Diferenciais I", "Turma de demonstração"
    )
    for student in students:
        await add_member(db, classroom, student)

    db.add_all(lesson_responses(classroom, *students))

    now = datetime.now(UTC)
    finished = Round(
        id=uuid4(),
        classroom_id=classroom.id,
        title="Rodada 1",
        focus="Equações separáveis",
        deadline=now - timedelta(days=1),
    )
    current = Round(
        id=uuid4(),
        classroom_id=classroom.id,
        title="Rodada 2",
        focus="Equilíbrio, estabilidade e bifurcação",
        deadline=now + timedelta(days=6),
        meeting_at=now + timedelta(days=3),
        meeting_place="Sala de estudos",
    )
    for item in (finished, current):
        db.add(item)
        await db.flush()
    rounds = [finished.id, current.id, None]
    exercises = [
        Exercise(id=uuid4(), classroom_id=classroom.id, author=professor, round_id=place, **data)
        for data, place in zip(EXERCISES, rounds, strict=True)
    ]
    for exercise in exercises:
        db.add(exercise)
        await db.flush()  # preserva a ordem no mural
    db.add(
        Submission(
            classroom_id=classroom.id,
            exercise_id=exercises[0].id,
            author=students[0],
            kind=SubmissionKind.INTERACTIVE,
            title="Peixes em um lago: minha solução",
            created_at=now - timedelta(days=2),
            theory_md="Equação separável e frações parciais.",
            steps_md="O crescimento é máximo em $P=K/2$, quando $t=\\frac{\\ln 9}{r}$.",
            equation_latex=LOGISTIC,
            params_json=EXERCISES[0]["default_params"],
        )
    )
    sheet = ValidatedFile(build_exercise_sheet(), "lista-1.pdf", "application/pdf", 2)
    await commit_with_files(
        db,
        storage,
        [sheet],
        owner_type=OwnerType.EXERCISE,
        owner_id=exercises[2].id,
        classroom_id=classroom.id,
    )
    return classroom.invite_code


async def main() -> None:
    settings = get_settings()
    if settings.env == "prod":
        sys.exit("O seed de demonstração não roda em produção.")
    engine = create_async_engine(settings.database_url)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        code = await seed(db, build_storage(settings))
    await engine.dispose()
    print(f"Turma criada com o código {code}." if code else "A demonstração já existe.")


if __name__ == "__main__":
    asyncio.run(main())
