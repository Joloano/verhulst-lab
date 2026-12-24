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


@pytest.mark.parametrize(
    "latex", ["X'' = 6m/4X^2", "y = 1/2x", r"y = 1/2\sin x", "dP/dt = rP/K(K-P)", "y = a/|x|x"]
)
def test_an_unclear_denominator_is_not_guessed(latex: str) -> None:
    with pytest.raises(MathParseError, match="onde o denominador acaba"):
        parse_equation(latex)


@pytest.mark.parametrize(
    ("latex", "expected"),
    [
        ("y = x/2 + 1", "x / 2 + 1"),
        (r"y = x/2\cdot a", "x / 2 * a"),
        ("y = a/(2x)", "a / (2 * x)"),
        ("y = |x/2|a", "abs(x / 2) * a"),
        ("y = ax/2", "a * x / 2"),
    ],
)
def test_a_slash_with_a_clear_end_is_read(latex: str, expected: str) -> None:
    assert parse_equation(latex).rhs_expression == expected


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
            "(F * cos(w * t) - b * x_dot - k * x) / m",
        ),
        (r"mx^{\prime\prime}(t) = -kx(t) - bx^{\prime}(t)", ("x", "t"), "(-k * x - b * x_dot) / m"),
        (r"x'' + ex = e^{-t}", ("x", "t"), "e^(-t) - e * x"),
        (r"\frac{d^{2}}{dt^{2}}x + 4x = 0", ("x", "t"), "-4 * x"),
        (r"\frac{md^2x}{dt^2}+\frac{bdx}{dt}=-kx", ("x", "t"), "(-k * x - b * x_dot) / m"),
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


FIRST_ORDER = [
    # Circuito, queda com resistência do ar e a forma padrão da equação linear.
    (r"L\frac{dI}{dt}+RI=E", ("I", "t"), "(E - R * I) / L", r"\frac{dI}{dt} = \frac{E - R I}{L}"),
    (r"L dI/dt + RI = E", ("I", "t"), "(E - R * I) / L", r"\frac{dI}{dt} = \frac{E - R I}{L}"),
    # Como sai do editor, com o L dentro da fração.
    (r"\frac{LdI}{dt}+RI=E", ("I", "t"), "(E - R * I) / L", r"\frac{dI}{dt} = \frac{E - R I}{L}"),
    (
        r"\frac{0,5m\cdot dv}{dt}=mg",
        ("v", "t"),
        "m * g / (0.5 * m)",
        r"\frac{dv}{dt} = \frac{m g}{0{,}5 m}",
    ),
    (
        r"m\frac{dv}{dt} = mg - kv",
        ("v", "t"),
        "(m * g - k * v) / m",
        r"\frac{dv}{dt} = \frac{m g - k v}{m}",
    ),
    (r"y' + 2y = x", ("y", "x"), "x - 2 * y", "y' = x - 2 y"),
    # Do outro lado, com sinal trocado ou na notação de Newton.
    (r"E - RI = L\dot{I}", ("I", "t"), "(E - R * I) / L", r"\dot{I} = \frac{E - R I}{L}"),
    (r"-y' = 2y", ("y", "t"), "-2 * y", "y' = -2 y"),
    (r"(-2)y' = 4y", ("y", "t"), "(-4 * y) / 2", r"y' = \frac{-4 y}{2}"),
    (r"\frac{-dP}{dt} = kP", ("P", "t"), "-k * P", r"\frac{dP}{dt} = -k P"),
    (r"3 - y' - y = 0", ("y", "t"), "3 - y", "y' = 3 - y"),
    # Sem o ponto, a tela mostraria 32x.
    (r"y' - 3\cdot 2x = 0", ("y", "x"), "3 * 2 * x", r"y' = 3 \cdot 2 x"),
    # Separada, como no começo de uma resolução.
    (
        r"\frac{1}{P}\frac{dP}{dt} = r\left(1-\frac{P}{K}\right)",
        ("P", "t"),
        "r * (1 - P / K) * P",
        r"\frac{dP}{dt} = r \left(1 - \frac{P}{K}\right) P",
    ),
    (r"\frac{P'(t)}{P(t)} = r", ("P", "t"), "r * P", "P' = r P"),
    (
        r"\frac{L}{R}\frac{dI}{dt} + I = \frac{E}{R}",
        ("I", "t"),
        "(E / R - I) * R / L",
        r"\frac{dI}{dt} = \frac{\left(\frac{E}{R} - I\right) R}{L}",
    ),
    (r"\frac{d}{dt}N = 0", ("N", "t"), "0", None),
    (
        r"xy' + y = 0,5\sin(2x)|x|",
        ("y", "x"),
        "(0.5 * sin(2 * x) * abs(x) - y) / x",
        r"y' = \frac{0{,}5 \sin\left(2 x\right) \left|x\right| - y}{x}",
    ),
    (
        r"(1+x^2)y' + \omega y = \sqrt{x}e^{-2x}",
        ("y", "x"),
        "(sqrt(x) * e^(-2 * x) - omega * y) / (1 + x^2)",
        r"y' = \frac{\sqrt{x} e^{-2 x} - \omega  y}{1 + x^{2}}",
    ),
]


@pytest.mark.parametrize(("latex", "variables", "expected", "shown"), FIRST_ORDER)
def test_first_order_is_isolated_and_shown(
    latex: str, variables: tuple[str, str], expected: str, shown: str | None
) -> None:
    parsed = parse_equation(latex)
    assert parsed.equation_type == "ODE_1ST"
    assert (parsed.dependent_var, parsed.independent_var) == variables
    assert (parsed.rhs_expression, parsed.isolated_latex) == (expected, shown)
    assert not {p.name for p in parsed.detected_parameters} & {*variables, f"{variables[0]}_dot"}
    if shown is not None:
        # O que a tela mostra é lido como a mesma equação, agora já isolada.
        again = parse_equation(shown)
        assert (again.rhs_expression, again.isolated_latex) == (expected, None)


def test_isolating_by_algebra_when_the_derivative_is_inside_parentheses() -> None:
    parsed = parse_equation(r"2(y' + y) = x + y'")
    assert (parsed.rhs_expression, parsed.isolated_latex) == ("x - 2*y", "y' = x - 2 y")


def test_the_isolated_form_keeps_the_exact_solution() -> None:
    parsed = parse_equation(r"L\frac{dI}{dt}+RI=E")
    assert parsed.analytic_closed_form is not None
    values = {"E": 12, "R": 4, "L": 2, "I0": 0}
    assert _evaluate(parsed.analytic_closed_form, t=0, **values) == pytest.approx(0)
    expected = 3 * (1 - math.exp(-2 * 0.7))
    assert _evaluate(parsed.analytic_closed_form, t=0.7, **values) == pytest.approx(expected)


@pytest.mark.parametrize(
    "latex",
    [r"\frac{dP}{dt} = rP", "P' = rP", r"P(t) = e^{t}", "x'' = -x", r"{\frac{dP}{dt}} = r P"],
)
def test_an_equation_already_isolated_stays_as_written(latex: str) -> None:
    assert parse_equation(latex).isolated_latex is None


@pytest.mark.parametrize(
    "latex",
    [r"\sqrt{m}y' + (y + \ln b)^2 = a^r", r"y' = y^2 - e^{-c}y + 1"],
)
def test_unusual_coefficients_only_lose_the_exact_solution(latex: str) -> None:
    assert parse_equation(latex).analytic_closed_form is None


@pytest.mark.parametrize(
    ("latex", "message"),
    [
        (r"(y')^2 = y", "Não foi possível isolar"),
        (r"e^{y'} = x", "Não foi possível isolar"),
        (r"y'y' = x", "Não foi possível isolar"),
        (r"y' - y' = 1", "Não foi possível isolar"),
        (r"0y' = x", "Não foi possível isolar"),
        (r"(1-1)y' = x", "Não foi possível isolar"),
        (r"y' + z' = 1", "Use uma única função"),
        (r"\frac{dy}{dt} + \frac{dy}{dx} = 1", "Derive sempre em relação à mesma variável"),
        (r"\theta' = -\theta", "Use uma letra comum"),
        (r"\frac{d^{2}\theta}{dt^{2}} = -\sin\theta", "Use uma letra comum"),
        (r"y' + 2y", "exatamente um sinal de igual"),
        (r"3y = 2", "Lado esquerdo não reconhecido"),
    ],
)
def test_first_order_that_cannot_be_isolated(latex: str, message: str) -> None:
    with pytest.raises(MathParseError, match=re.escape(message)):
        parse_equation(latex)


@pytest.mark.parametrize(
    "latex",
    [
        r"2(y' + (a+b+c+d+f)^{40}) = 0",
        r"2(x'' + ((a+b)^{30}+c)^{30}) = 0",
        r"y' = (((y+a+b)^3+c+d)^3+f+g)^3",
        r"y' = ((((y+a)^3+b)^3+c)^3+d)^3",
        r"y' = \ln((((y+a)^3+b)^3+c)^3+d)y",
        r"y' + (a+b+c+d+f+g)^{64} = 0",
        # O SymPy junta os expoentes: aqui, 2048 e 720.
        r"2(y' + ((\sqrt{a+b})^{64})^{64}) = 0",
        r"2(y' + (((\sqrt{K+k})^{12})^{40})^{3}) = 0",
        r"(a-0,5)^{40}(x'' + (b-x)^{2}) = 0",
        r"y' = ((\sqrt{y+a})^{64})^{64}",
    ],
)
def test_huge_expansions_are_not_attempted(latex: str) -> None:
    """O servidor não pode ficar preso por causa de uma equação curta."""
    started = time.perf_counter()
    try:
        parsed = parse_equation(latex)
    except MathParseError as error:
        assert "complexa demais" in str(error)
    else:
        assert parsed.analytic_closed_form is None
    assert time.perf_counter() - started < 1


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


def system(first: str, second: str) -> str:
    return rf"\begin{{cases}}{first}\\{second}\end{{cases}}"


@pytest.mark.parametrize(
    ("latex", "expressions", "parameters"),
    [
        (
            system(r"\frac{dx}{dt}=ax-bxy", r"\frac{dy}{dt}=-cy+dxy"),
            "a * x - b * x * y; -c * y + d * x * y",
            ["a", "b", "c", "d"],
        ),
        (system("x'(t)=ay(t)", "y'(t)=-x(t)"), "a * y; -x", ["a"]),
        (f"$${system("x'=y", "y'=-x")}$$", "y; -x", []),
        (r"\begin{cases} x'=y \\[4pt] y'=x+t \end{cases}", "y; x + t", []),
        (
            system(r"\frac{dS}{dt}=-\beta SI", r"\frac{dI}{dt}=\beta SI-\gamma I"),
            "-beta * S * I; beta * S * I - gamma * I",
            ["beta", "gamma"],
        ),
    ],
)
def test_reads_a_system_of_two_equations(
    latex: str, expressions: str, parameters: list[str]
) -> None:
    parsed = parse_equation(latex)
    assert (parsed.equation_type, parsed.independent_var) == ("SYSTEM", "t")
    assert parsed.expressions == expressions
    assert sorted(p.name for p in parsed.detected_parameters) == parameters
    assert parsed.isolated_latex is None


def test_isolates_each_derivative_of_a_system() -> None:
    parsed = parse_equation(system("2x'+x=y", "y'=-x"))
    assert parsed.expressions == "(y - x) / 2; -x"
    assert parsed.isolated_latex == system(r"x' = \frac{y - x}{2}", "y'=-x")
    assert parsed.second is not None
    assert (parsed.dependent_var, parsed.second.dependent_var) == ("x", "y")


@pytest.mark.parametrize(
    ("latex", "message"),
    [
        (system("x'=y", " "), "Falta escrever a equação 2 do sistema."),
        (system("", "y'=x"), "Falta escrever a equação 1 do sistema."),
        (system("x'=y", "x'=-x"), "As duas equações são sobre x"),
        (system("x'=y", "y''=-x"), "Na equação 2 do sistema, use uma primeira derivada"),
        (system("x=y", "y'=-x"), "Na equação 1 do sistema, use uma primeira derivada"),
        (system("x'+y'=1", "y'=x"), "Na equação 1 do sistema, deixe a derivada de uma função só"),
        (system(r"\frac{dx}{dt}=y", r"\frac{dy}{ds}=x"), "em relação à mesma variável"),
        (r"\begin{cases}x'=y\end{cases}", "Um sistema tem duas equações"),
        (r"\begin{cases}x'=y\\y'=x\\z'=1\end{cases}", "Um sistema tem duas equações"),
        (system("x'=1/0", "y'=x"), "zero"),
        (system("x'=" + "x+" * 300 + "1", "y'=x"), "limite de 500 caracteres"),
    ],
)
def test_explains_what_is_wrong_in_a_system(latex: str, message: str) -> None:
    with pytest.raises(MathParseError) as caught:
        parse_equation(latex)
    assert message in str(caught.value)


@pytest.mark.parametrize(
    "written",
    [
        r"i'=6\operatorname{degrau}(t-2)-2i",
        r"i'=6\,\mathcal{U}(t-2)-2i",
        r"i'=6\operatorname{H}(t-2)-2i",
        "i'=6degrau(t-2)-2i",
    ],
)
def test_reads_a_unit_step(written: str) -> None:
    parsed = parse_equation(written)
    assert parsed.rhs_expression == "6 * step(t - 2) - 2 * i"
    assert parsed.analytic_closed_form is None
    # Uma letra H ou U comum continua sendo um parâmetro.
    assert parse_equation("i'=H(t-2)").rhs_expression == "H * (t - 2)"


def test_shows_a_step_by_its_name_when_isolating() -> None:
    assert parse_equation(r"2i'+i=\operatorname{degrau}(t-2)").isolated_latex == (
        r"i' = \frac{\operatorname{degrau}\left(t - 2\right) - i}{2}"
    )
    parsed = parse_equation(r"2(i'+i)=\operatorname{degrau}(t-2)")
    assert parsed.rhs_expression == "-i + step(t - 2)/2"
    assert r"\operatorname{degrau}\left(t - 2\right)" in str(parsed.isolated_latex)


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
        assert parse_equation(latex).expressions == rhs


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
