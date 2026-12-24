"""O gate e a base de conhecimento, lidos antes de cada mudança, precisam acompanhar o código."""

import importlib
import re
from pathlib import Path

import pytest

from app.core.config import Settings
from app.db.models import Base, EquationKind
from app.main import create_app
from app.services.math_parser import ALIASES, FUNCTIONS

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    ("code", "is_accepted"),
    [
        ("from sympy import sympify as read", False),
        ("sp.sympify(text)", False),
        ("sp.S(text)", False),
        ("parse_expr(text)", False),
        ("import sympy.parsing.latex", False),
        ("from sympy.parsing.latex import parse_latex", False),
        ("from sympy import parsing", False),
        ("sp.parsing.sympy_parser.parse_expr(text)", False),
        ("eval(text)", False),
        ('"""Nunca use `sympify` nem `parse_expr`."""  # sympy.parsing', True),
        ("half = sp.S.Half", True),
    ],
)
def test_the_gate_refuses_what_evaluates_text(
    code: str, is_accepted: bool, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.syspath_prepend(ROOT / "scripts")
    gate = importlib.import_module("verify_harness")
    monkeypatch.setattr(gate, "ROOT", tmp_path)
    app = tmp_path / "backend" / "app"
    app.mkdir(parents=True)
    (app / "conta.py").write_text(code, "utf-8")
    assert gate.check_security_invariants() is is_accepted


def test_production_hands_every_variable_to_the_containers() -> None:
    names = re.findall(r"^(\w+)=", (ROOT / ".env.prod.example").read_text("utf-8"), re.MULTILINE)
    compose = (ROOT / "docker-compose.prod.yml").read_text("utf-8")
    assert "GEMINI_MODEL" in names
    assert not {name for name in names if f"${{{name}" not in compose}


def knowledge(name: str) -> str:
    return (ROOT / "docs" / "knowledge" / name).read_text("utf-8")


def test_the_knowledge_base_describes_the_formula_reader() -> None:
    text = knowledge("01-math-and-numerical.md")
    names = {*EquationKind, *FUNCTIONS, *ALIASES}
    assert not {name for name in names if f"`{name}`" not in text}


def test_the_knowledge_base_lists_every_column() -> None:
    text = knowledge("02-backend-api-and-db.md")
    for table in Base.metadata.sorted_tables:
        listed = re.search(rf"`{table.name} \((.*?)\)`", text)
        assert listed, table.name
        missing = {column.name for column in table.columns} - set(re.findall(r"\w+", listed[1]))
        assert not missing, (table.name, missing)


def test_the_knowledge_base_lists_every_route() -> None:
    def plain(text: str) -> str:
        """Sem o nome dos parâmetros, que no documento estão em português."""
        return re.sub(r"\{\w+\}", "{}", text)

    text = plain(knowledge("02-backend-api-and-db.md"))
    app = create_app(Settings(env="test", database_url="postgresql+asyncpg://u:p@127.0.0.1/b"))
    routes = {plain(path.removeprefix("/api/v1")) for path in app.openapi()["paths"]}
    assert not {route for route in routes if not re.search(re.escape(route) + r"(?![\w/{])", text)}
