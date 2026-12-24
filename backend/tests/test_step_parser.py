"""Leitura dos passos de uma resolução.

A tabela `steps.fixture.json` é compartilhada: aqui se confere o que o servidor lê, e em
`frontend/src/lab/steps.test.ts`, o que a interface conclui daquela leitura. Para incluir um passo,
escreva `latex`, `status` e `title` e rode `python -m tests.test_step_parser`, que preenche `read`.
"""

import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import pytest

from app.services.math_parser import MathParseError, ParsedEquation, parse_equation
from app.services.step_parser import Relation, Subject, parse_step

from .conftest import Register

TABLE = Path(__file__).parents[2] / "frontend/src/lab/steps.fixture.json"
SHOWN = ("equation_type", "dependent_var", "independent_var", "rhs_expression")


def shown(equation: ParsedEquation) -> dict[str, Any]:
    second = {"second": asdict(equation.second)} if equation.second else {}
    return {name: getattr(equation, name) for name in SHOWN} | second


def read(latex: str, equation: ParsedEquation) -> list[dict[str, Any]] | str:
    subject = Subject(
        equation.dependent_var,
        equation.independent_var,
        2 if equation.equation_type == "ODE_2ND" else 1,
        equation.second.dependent_var if equation.second else None,
        any(parameter.name == "d" for parameter in equation.detected_parameters),
    )
    try:
        step = parse_step(latex, subject)
    except MathParseError as error:
        return str(error)
    return [
        {"relation": asdict(found)} if isinstance(found, Relation) else {"equation": shown(found)}
        for found in step
    ]


def steps() -> list[Any]:
    table = json.loads(TABLE.read_text("utf-8"))
    return [
        pytest.param(group["model"], step, id=step["latex"])
        for group in table
        for step in group["steps"]
    ]


@pytest.mark.parametrize(("model", "step"), steps())
def test_reads_the_steps_of_the_shared_table(model: str, step: dict[str, Any]) -> None:
    assert read(step["latex"], parse_equation(model)) == step["read"]


def test_the_table_has_the_models_the_interface_uses() -> None:
    for group in json.loads(TABLE.read_text("utf-8")):
        assert shown(parse_equation(group["model"])) == group["equation"]


def terms(latex: str, *, dependent: str = "P", order: Any = 1) -> tuple[list[str], list[str]]:
    (found,) = parse_step(latex, Subject(dependent, "t", order))
    assert isinstance(found, Relation)
    left, right = (
        [f"{term.kind} {term.expression} d{term.variable}" for term in side]
        for side in (found.left, found.right)
    )
    return left, right


@pytest.mark.parametrize(
    "latex",
    [
        r"\int\frac{dP}{P}=\int r\,dt",
        r"\int\frac{1}{P}dP=\int r\,dt",
        r"\int_{}^{}\frac{1}{P}\,\mathrm{d}P=\int r\differentialD t",
        r"∫\frac{1}{P}dP=\int_{{}}^{{}}r\,dt",
        r"\int_{P_0}^{P}\frac{du}{u}=\int_0^t r\,ds",
        r"\int\frac{1}{P}\operatorname{d}P=r\int dt",
        r"\Rightarrow\int\frac{1}{P(t)}dP=\int r\,dt",
    ],
)
def test_reads_the_same_integral_in_many_notations(latex: str) -> None:
    left, right = terms(latex)
    assert left == ["integral 1 / P dP"]
    assert right in (["integral r dt"], ["integral r * 1 dt"])


def test_keeps_each_term_with_its_sign_and_constant() -> None:
    left, right = terms(r"\frac{1}{K}\int\frac{dP}{P}-\int\frac{2\,dP}{K-P}+P=rt-3\int t\,dt")
    assert left == ["integral 1 / K * (1 / P) dP", "integral -2 / (K - P) dP", "value P dNone"]
    assert right == ["integral -3 * t dt", "value r * t dNone"]


def test_the_integral_undoes_the_derivative() -> None:
    assert terms(r"\int\frac{d}{dt}\left(Pe^{rt}\right)dt=\int 2\,dt") == (
        ["value P * e^(r * t) dNone"],
        ["integral 2 dt"],
    )


@pytest.mark.parametrize(
    ("latex", "dependent"),
    [(r"Ri\div L=\int i\,dt", "i"), (r"\frac{p\exp(t)}{2}=\int p\,dt", "p")],
)
def test_commands_are_not_taken_for_variables(latex: str, dependent: str) -> None:
    left, right = terms(latex, dependent=dependent)
    assert [term.split()[0] for term in (*left, *right)] == ["value", "integral"]


@pytest.mark.parametrize(
    ("latex", "message"),
    [
        (r"\ln P", "Falta o sinal de igual."),
        ("=".join("P" * 8), "Confira até 6 igualdades por passo."),
        ("P" * 501 + "=1", "limite de 500 caracteres"),
        (r"\int P=1", "Falta dizer em relação a quê se integra"),
        (r"P\int dt=1", "Só constantes podem ficar fora da integral, e P varia."),
        (r"\int_0^5 P\,dt=1", "se o de cima for a variável"),
        (r"\int_0 P\,dt=1", "Falta o limite de cima"),
        (r"\ln\int P\,dt=1", "parcela separada"),
        (r"\int\int P\,dt\,dt=1", "integral dentro de outra conta"),
        (r"\frac{d}{dt}P^2=1", "Ponha entre parênteses"),
        (r"P^2)'=1", "Falta abrir um parêntese."),
        (r"\int\frac{dN}{dt}dt=1", "Use só P e a primeira derivada dela"),
        ("P(5)=1", "O valor da solução em um instante, como P(5), não é conferido."),
        ("P'(0)=1", "como P'(0), não é conferido"),
        ("ln(P)=" + "+".join("abcdfghijklmnopqrsuvwxyz"), "letras."),
        ("\ue003P=1", "Caractere não permitido."),
        ("P=1/0", "zero"),
    ],
)
def test_explains_what_it_does_not_read(latex: str, message: str) -> None:
    with pytest.raises(MathParseError) as caught:
        parse_step(latex, Subject("P", "t"))
    assert message in str(caught.value)


def test_a_differential_after_a_slash_is_clear() -> None:
    logistic = parse_equation("dP/dt = rP(1-P/K)")
    assert read("1/P dP = r dt", logistic) == read(r"\frac{1}{P}dP = r dt", logistic)
    assert "onde o denominador acaba" in str(read("P/K(K-P) = Ae^{rt}", logistic))


async def test_the_route_reads_each_equality_of_a_chain(register: Register) -> None:
    ana = await register("Ana", "STUDENT")
    about = {"dependent": "P", "independent": "t", "order": 1}
    chain = r"P(t)=\frac{K}{1+9e^{-rt}}=\int r\,dt"
    reply = await ana.post("/math/step", json={"latex": chain, **about})
    first, second = reply.json()
    assert first["equation"]["rhs_expression"] == "K / (1 + 9 * e^(-r * t))"
    assert first["relation"] is None and second["equation"] is None
    assert second["relation"]["right"] == [{"kind": "integral", "expression": "r", "variable": "t"}]

    refused = await ana.post("/math/step", json={"latex": r"\int P=1", **about})
    assert refused.status_code == 422
    assert "em relação a quê" in refused.json()["detail"]
    strange = await ana.post("/math/step", json={"latex": "P=1", **about, "dependent": ".*"})
    assert strange.status_code == 422


async def test_the_route_knows_both_functions_and_the_constant_d(register: Register) -> None:
    ana = await register("Ana", "STUDENT")
    system = {"dependent": "x", "second": "y", "independent": "t", "order": 1, "has_d": True}
    reply = await ana.post("/math/step", json={"latex": r"\frac{dy}{dx}=dx-y", **system})
    (step,) = reply.json()
    (left,), (right,) = step["relation"]["left"], step["relation"]["right"]
    assert (left["expression"], right["expression"]) == ("y_dot / x_dot", "d * x - y")


def rewrite() -> None:
    table = json.loads(TABLE.read_text("utf-8"))
    lines = ["["]
    for group in table:
        equation = parse_equation(group["model"])
        head = {**group, "equation": shown(equation)}
        head.pop("steps")
        lines.append(json.dumps(head, ensure_ascii=False)[:-1] + ', "steps": [')
        entries = [
            json.dumps({**step, "read": read(step["latex"], equation)}, ensure_ascii=False)
            for step in group["steps"]
        ]
        lines += [f"  {entry}," for entry in entries[:-1]] + [f"  {entries[-1]}", "]},"]
    lines[-1] = "]}"
    TABLE.write_text("\n".join([*lines, "]", ""]), "utf-8")


if __name__ == "__main__":
    rewrite()
