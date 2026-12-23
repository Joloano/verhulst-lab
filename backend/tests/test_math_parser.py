import itertools
import math
import re
import time
from pathlib import Path

import pytest
import sympy as sp
from httpx import AsyncClient

from app.services.math_parser import MathParseError, parse_equation
from tests.conftest import Register


@pytest.mark.parametrize(
    ("latex", "expected"),
    [
        (r"\frac{dP}{dt} = rP\left(1-\frac{P}{K}\right)", "r * P * (1 - P / K)"),
        (r"\frac{dP}{dt} = r P (1 - P/K) - h", "r * P * (1 - P / K) - h"),
        (
            r"\frac{dP}{dt}=r(1+a\sin(wt))P\left(1-\frac{P}{K}\right)",
            "r * (1 + a * sin(w * t)) * P * (1 - P / K)",
        ),
        (r"P'(t) = rP\ln\left(\frac{K}{P}\right)", "r * P * ln(K / P)"),
        (r"\dot{P} = r P(t)", "r * P"),
        (r"\frac{\mathrm{d}P}{\mathrm{d}t} = 0{,}5P", "0.5 * P"),
        (r"y' = -2y + \sin^2 x", "-2 * y + sin(x)^2"),
        (r"y = e^{-x^{2}}", "e^(-x^2)"),
        # Saída do leitor local, com chaves em volta das frações.
        (r"{\frac{d P}{d t}}=r P\left(1-{\frac{P}{K}}\right)", "r * P * (1 - P / K)"),
        # Como se escreve no Brasil, e o valor inicial sem subscrito.
        (r"P' = 0,5P + 1{,}25", "0.5 * P + 1.25"),
        (r"y' = 10y + 2\sin 0", "10 * y + 2 * sin(0)"),
        (r"P(t) = rP0e^{-t}", "r * P_0 * e^(-t)"),
        (r"y' = a-(b-y)", "a - (b - y)"),
        (r"y' = \frac{1}{2}|y-1|", "1 / 2 * abs(y - 1)"),
        (r"y' = K_{max} y", "K_max * y"),
        # Seno e tangente como em sala de aula, com e sem parênteses.
        (r"u'' = -\frac{g}{L} sen u", "-g / L * sin(u)"),
        (r"y(t) = tg(t)", "tan(t)"),
        (r"x(t) = \frac{t}{4} sen(2t)", "t / 4 * sin(2 * t)"),
        (r"y = A\operatorname{sen}wx + \operatorname{tg}^2x", "A * sin(w * x) + tan(x)^2"),
        (r"y = \sen x\cdot\mathrm{tg}\left(2x\right)", "sin(x) * tan(2 * x)"),
        (r"y = \operatorname{\mathrm{sen}}\left(x\right)", "sin(x)"),
    ],
)
def test_normalizes_supported_notation(latex: str, expected: str) -> None:
    assert parse_equation(latex).rhs_expression == expected


@pytest.mark.parametrize(
    ("latex", "message"),
    [
        ("u'' = -senu", "“senu” parece ter a função sen"),
        ("y = 2cost", "“cost” parece ter a função cos"),
        ("y = rlnx", "“rlnx” parece ter a função ln"),
        ("y = Asen(wx)", "“Asen” parece ter a função sen"),
        ("y = arcsenx", "Função não permitida: arcsen."),
        (r"y = \operatorname{senh}(x)", "Função não permitida: senh."),
        (r"v = \operatorname{tg}", "Falta o argumento da função"),
        (r"y = \sin + 1", "Falta o argumento da função"),
    ],
)
def test_letters_that_look_like_a_function_are_not_a_product(latex: str, message: str) -> None:
    with pytest.raises(MathParseError, match=re.escape(message)):
        parse_equation(latex)


@pytest.mark.parametrize("product", ["mgt", "rKt", "abe", "xet", "kmP", "LCt", "text"])
def test_ordinary_products_are_still_products(product: str) -> None:
    assert parse_equation(f"y = {product}").rhs_expression == " * ".join(product)


def test_detects_variables_type_and_ordered_parameters() -> None:
    parsed = parse_equation(r"\frac{dP}{dt} = b + r(1+a\sin(wt))P(1-\frac{P}{K}) - h")
    assert parsed.equation_type == "ODE_1ST"
    assert (parsed.dependent_var, parsed.independent_var) == ("P", "t")
    defaults = {p.name: p.default for p in parsed.detected_parameters}
    assert list(defaults) == ["r", "K", "h", "a", "w", "b"]
    assert defaults == {"r": 0.5, "K": 100, "h": 5, "a": 0.3, "w": 1, "b": 1}
    assert all(p.min <= p.default <= p.max for p in parsed.detected_parameters)


def test_explicit_function() -> None:
    parsed = parse_equation(r"P(t) = \frac{K}{1+9e^{-rt}}")
    assert parsed.equation_type == "EXPLICIT_FN"
    assert parsed.analytic_closed_form is None
    assert parsed.independent_var == "t"


def _evaluate(expression: str, **values: float) -> float:
    names = {name: sp.Symbol(name) for name in values}
    source = expression.replace("ln(", "log(")
    tree = sp.sympify(source, locals={**names, "e": sp.E})
    return float(tree.subs({names[k]: v for k, v in values.items()}))


@pytest.mark.parametrize(
    "rhs", [r"rP(1-\frac{P}{K})", r"rP - \frac{rP^2}{K}", r"\frac{r}{K}P(K-P)"]
)
def test_logistic_closed_form(rhs: str) -> None:
    solution = parse_equation(rf"\frac{{dP}}{{dt}} = {rhs}").analytic_closed_form
    assert solution is not None
    values = {"r": 0.5, "K": 100, "P0": 10}
    assert _evaluate(solution, t=0, **values) == pytest.approx(10)
    expected = 100 / (1 + 9 * math.exp(-0.5 * 4))
    assert _evaluate(solution, t=4, **values) == pytest.approx(expected)


def test_gompertz_closed_form() -> None:
    solution = parse_equation(r"\frac{dP}{dt} = rP\ln(\frac{K}{P})").analytic_closed_form
    assert solution is not None
    expected = 100 * math.exp(math.log(0.1) * math.exp(-0.5 * 3))
    assert _evaluate(solution, t=3, r=0.5, K=100, P0=10) == pytest.approx(expected)


@pytest.mark.parametrize(
    "rhs",
    [
        "rP(1-P/K)-h",
        r"rP(1-\frac{P}{K(1+a\sin(wt))})",
        r"r\tan(t)P(1-P/K)",
        "P^3",
        "t + P",
    ],
)
def test_no_closed_form_outside_known_families(rhs: str) -> None:
    assert parse_equation(f"dP/dt = {rhs}").analytic_closed_form is None


@pytest.mark.parametrize(
    "rhs",
    [
        r"r(1+a\sin(wt))P(1-\frac{P}{K})",
        r"r(1+a\cos(wt+1))P(1-\frac{P}{K})",
        r"re^{-at}P(1-\frac{P}{K})",
        r"(r+at^2)P(1-\frac{P}{K})",
        r"r(1+a\sin(wt))P\ln(\frac{K}{P})",
    ],
)
def test_time_varying_rate_solution_satisfies_the_equation(rhs: str) -> None:
    """Substitui a solução na EDO: P(0) = P0 e P' = f(t, P) em vários instantes."""
    parsed = parse_equation(rf"\frac{{dP}}{{dt}} = {rhs}")
    assert parsed.analytic_closed_form is not None
    values = {"r": 0.5, "K": 100, "a": 0.9, "w": 2, "P0": 10}

    def solution(t: float) -> float:
        return _evaluate(parsed.analytic_closed_form or "", t=t, **values)

    assert solution(0) == pytest.approx(10)
    for t in (0.7, 2.0, 5.3):
        slope = (solution(t + 1e-4) - solution(t - 1e-4)) / 2e-4
        expected = _evaluate(parsed.rhs_expression, t=t, P=solution(t), **values)
        assert slope == pytest.approx(expected, rel=1e-5)


@pytest.mark.parametrize(
    ("equation", "values", "start"),
    [
        (r"\frac{dN}{dt}=-kN", {"k": 0.12}, 100),
        (r"\frac{dN}{dt}=-k(1+\sin(t))N", {"k": 0.12}, 100),
        (r"\frac{dT}{dt}=-k\left(T-A\right)", {"k": 0.07, "A": 20}, 90),
        (r"\frac{dQ}{dt}=cv-\frac{v}{V}Q", {"c": 2, "v": 5, "V": 100}, 0),
        (r"\frac{dv}{dt}=g-\frac{k}{m}v", {"g": 9.8, "k": 12, "m": 80}, 0),
        (r"\frac{dX}{dt}=k(a-X)(b-X)", {"k": 0.02, "a": 100, "b": 60}, 0),
        (r"\frac{dy}{dt}=-|k|y", {"k": -0.4}, -3),
        (r"\frac{dy}{dt}=-ey+1", {}, -3),
    ],
)
def test_applied_problems_have_exact_solutions(
    equation: str, values: dict[str, float], start: float
) -> None:
    parsed = parse_equation(equation)
    solution, dependent = parsed.analytic_closed_form, parsed.dependent_var
    assert solution is not None
    known = {**values, f"{dependent}0": start}

    def at(t: float) -> float:
        return _evaluate(solution, t=t, **known)

    assert at(0) == pytest.approx(start)
    for t in (0.3, 1.1, 2.4):
        slope = (at(t + 1e-4) - at(t - 1e-4)) / 2e-4
        rate = _evaluate(parsed.rhs_expression, **{"t": t, dependent: at(t)}, **values)
        assert slope == pytest.approx(rate, rel=1e-5)


@pytest.mark.parametrize(
    ("latex", "variables", "expected"),
    [
        (r"x'' = -4x", ("x", "t"), "-4 * x"),
        (r"\ddot{x} = -4x - 0,5\dot{x}", ("x", "t"), "-4 * x - 0.5 * x_dot"),
        (r"\frac{d^2x}{dt^2} = -\frac{g}{L}\sin x", ("x", "t"), "-g / L * sin(x)"),
        (r"\frac{d^{2} y}{d x^{2}} + y = 0", ("y", "x"), "-y"),
        (
            r"m\frac{d^2x}{dt^2}+b\frac{dx}{dt}+kx=F\cos\left(wt\right)",
            ("x", "t"),
            "F*cos(t*w)/m - b*x_dot/m - k*x/m",
        ),
        (r"mx^{\prime\prime}(t) = -kx(t) - bx^{\prime}(t)", ("x", "t"), "-b*x_dot/m - k*x/m"),
        (r"x'' + ex = e^{-t}", ("x", "t"), "-e*x + exp(-t)"),
    ],
)
def test_second_order_is_isolated(latex: str, variables: tuple[str, str], expected: str) -> None:
    parsed = parse_equation(latex)
    assert parsed.equation_type == "ODE_2ND"
    assert (parsed.dependent_var, parsed.independent_var) == variables
    assert parsed.rhs_expression == expected
    names = {p.name for p in parsed.detected_parameters}
    assert not names & {"x", "y", "t", "x_dot", "x_dot2"}


@pytest.mark.parametrize(
    "latex",
    [r"(x'')^2 = x", r"|x''| = 4", r"x'' + y'' = 0", r"0 = x'' - x'' + x", "x''", "\ue002 = x"],
)
def test_second_order_that_cannot_be_isolated(latex: str) -> None:
    with pytest.raises(MathParseError):
        parse_equation(latex)


@pytest.mark.parametrize(
    ("written", "isolated"),
    [
        (r"x'' + |x'|x' + x = 0", r"x'' = -|x'|x' - x"),
        (r"x'' + |x|x = 0", r"x'' = -|x|x"),
        (r"mx'' + k\sqrt{x^2}x = 0", r"x'' = -\frac{k}{m}\sqrt{x^2}x"),
        (r"x'' + \sqrt{(x')^2}x' = 0", r"x'' = -\sqrt{(x')^2}x'"),
        (r"x'' + |k|x' + \sqrt{km}x = 0", r"x'' = -|k|x' - \sqrt{km}x"),
        (r"x'' + \ln(x^2) = |x - kt|", r"x'' = |x - kt| - \ln(x^2)"),
    ],
)
def test_isolating_the_second_derivative_does_not_change_the_motion(
    written: str, isolated: str
) -> None:
    """Posição, velocidade e constantes podem ser negativas."""
    first, second = (parse_equation(latex).rhs_expression for latex in (written, isolated))
    for x, rate in itertools.product((-2.0, 0.5, 3.0), (-1.5, 0.7)):
        values = {"x": x, "x_dot": rate, "k": -3.0, "m": -2.0, "t": 1.25}
        assert _evaluate(first, **values) == pytest.approx(_evaluate(second, **values))


@pytest.mark.parametrize(
    ("file", "minimum"),
    [
        # O Estúdio reconhece um modelo por esta expressão, para explicar cada letra.
        ("lab/presets.ts", 14),
        # A conferência é testada com as soluções do gabarito já lidas.
        ("problems/catalog.test.ts", 15),
    ],
)
def test_interface_formulas_match_what_the_parser_returns(file: str, minimum: int) -> None:
    source = (Path(__file__).parents[2] / "frontend/src" / file).read_text("utf-8")
    formulas = re.findall(r'latex: String\.raw`(.+?)`,\s+rhs: "(.+?)"', source)
    assert len(formulas) >= minimum
    for latex, rhs in formulas:
        assert parse_equation(latex).rhs_expression == rhs


MALICIOUS = [
    "__import__('os').system('ls')",
    "y = __import__('os').system('ls')",
    "y = eval(x)",
    "y = open(x)",
    r"y = \input{/etc/passwd}",
    r"y = \write18{ls}",
    r"y = \operatorname{system}(x)",
    "y = x.__class__",
    "y = lambda: 1",
    "y = 9^{9^{9^{9}}}",
    "y = ((9^{64})^{64})^{64}",
    "y = " + "(" * 60 + "x" + ")" * 60,
    "y = 1/0",
    "y = x = 2",
    "y = ",
    "",
    "x" * 2000,
]


@pytest.mark.parametrize("latex", MALICIOUS)
async def test_invalid_input_returns_422(register: Register, latex: str) -> None:
    account = await register("ana", "STUDENT")
    response = await account.post("/math/parse", json={"latex": latex})
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)


async def test_parse_endpoint_contract(client: AsyncClient, register: Register) -> None:
    anonymous = await client.post("/api/v1/math/parse", json={"latex": "y=x"})
    assert anonymous.status_code == 401
    account = await register("ana", "STUDENT")
    response = await account.post("/math/parse", json={"latex": r"\frac{dP}{dt}=rP(1-\frac{P}{K})"})
    assert response.status_code == 200
    body = response.json()
    assert body["rhs_expression"] == "r * P * (1 - P / K)"
    assert body["detected_parameters"][0] == {
        "name": "r",
        "default": 0.5,
        "min": 0,
        "max": 3,
        "step": 0.01,
    }


def test_parsing_stays_fast_at_the_complexity_limit() -> None:
    parse_equation("dP/dt = rP(1-P/K)")  # aquece os caches do SymPy
    start = time.perf_counter()
    for latex in ("dP/dt = " + "+".join(["aP"] * 60), "dP/dt = " + "(a+P)(b+P)(c+P)" * 5):
        try:
            parse_equation(latex)
        except MathParseError:
            pass
    assert time.perf_counter() - start < 1
