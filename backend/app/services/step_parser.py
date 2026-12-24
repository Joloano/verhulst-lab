r"""Leitura de um passo da resolução: integrais, diferenciais e formas implícitas.

Um passo é uma igualdade entre dois lados, e cada lado, uma soma de termos. Aqui eles só são
separados. Conferir o passo é derivar os dois lados ao longo da solução, o que a interface faz.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import pairwise, product
from typing import Literal

from app.services.math_parser import (
    DIFFERENTIAL,
    MAX_LATEX_LENGTH,
    MAX_PARAMETERS,
    OPERATOR,
    Bin,
    Call,
    MathParseError,
    Neg,
    Node,
    Num,
    ParsedEquation,
    Parser,
    Sym,
    Token,
    addends,
    checked_text,
    coefficient_of,
    contains,
    mark_derivatives,
    names_in,
    parse_equation,
    rate_name,
    sides_of,
    to_expression,
    to_sympy,
    tokenize,
    total_of,
)

ONE = Num("1")
# Igualdades em uma cadeia, como a = b = c.
MAX_EQUALITIES = 6
# Cada `dx` que pode ser lido de duas formas dobra as leituras a tentar.
MAX_DOUBTS = 5

# `differential` é um dt fora de uma integral; `derivative`, o operador d/dt sobre um parêntese.
Kind = Literal["value", "integral", "differential", "derivative"]


@dataclass(frozen=True, slots=True)
class Subject:
    """Do que trata a equação que a pessoa resolve."""

    dependent: str
    independent: str
    order: Literal[1, 2] = 1
    # A outra função, em um sistema.
    second: str | None = None
    # Se d é uma constante do modelo, como em y' = -cy + dxy.
    has_d: bool = False

    @property
    def functions(self) -> tuple[str, ...]:
        return (self.dependent, *([self.second] if self.second else []))

    @property
    def letters(self) -> tuple[str, ...]:
        """O que varia."""
        return (*self.functions, self.independent)


@dataclass(frozen=True, slots=True)
class Term:
    kind: Kind
    # O próprio valor, o que se integra ou o que se deriva.
    expression: str
    # Em relação a quê; `None` em um valor.
    variable: str | None = None


@dataclass(frozen=True, slots=True)
class Relation:
    left: list[Term]
    right: list[Term]

    @property
    def is_even(self) -> bool:
        """Se todas as parcelas têm um diferencial, ou nenhuma tem."""
        kinds = {term.kind for term in (*self.left, *self.right) if term.expression != "0"}
        return "differential" not in kinds or len(kinds) == 1


@dataclass(frozen=True, slots=True)
class _Piece:
    """O que não é uma conta comum. Na árvore, fica no lugar dela uma letra que ninguém digita."""

    kind: Kind
    node: Node
    variable: str


_INTEGRAL = re.compile(r"\\int(?![A-Za-z])")
# O editor deixa `_{}^{}` quando a pessoa não preenche os limites.
_EMPTY_LIMIT = re.compile(r"[_^]\s*(?:\{\s*\}|\{\s*\{\s*\}\s*\})")
_CONCLUSION = re.compile(r"\\(?:Rightarrow|Leftrightarrow|implies|iff|therefore)(?![A-Za-z])")
_D_OVER = re.compile(r"\\frac\s*\{\s*d\s*\}\s*\{\s*d\s*([A-Za-z])\s*\}\s*(?=([(\[{])?)")
_PRIMED_GROUP = re.compile(r"[)\]]\s*'")
_SECOND_DERIVATIVE = re.compile(r"\\frac\s*\{\s*d\s*\^|\\ddot|''")


def _replaced(node: Node, name: str, other: str) -> Node:
    match node:
        case Sym(name=found) if found == name:
            return Sym(other)
        case Neg(arg=arg):
            return Neg(_replaced(arg, name, other))
        case Call(fn=fn, arg=arg):
            return Call(fn, _replaced(arg, name, other))
        case Bin(op=op, left=left, right=right):
            return Bin(op, _replaced(left, name, other), _replaced(right, name, other))
        case _:
            return node


class _StepParser(Parser):
    def __init__(
        self, tokens: list[Token], dependent: str, pieces: dict[str, _Piece] | None = None
    ) -> None:
        super().__init__(tokens, dependent)
        self.pieces: dict[str, _Piece] = {} if pieces is None else pieces

    def _keep(self, kind: Kind, node: Node, variable: str) -> Node:
        name = f"#{len(self.pieces)}"
        self.pieces[name] = _Piece(kind, node, variable)
        return self._node(Sym(name))

    def _atom(self) -> Node:
        token = self._peek()
        if token is not None and token.kind in ("int", "diff", "deriv"):
            self.position += 1
            if token.kind == "diff":
                return self._keep("differential", ONE, token.value)
            if token.kind == "deriv":
                return self._keep("derivative", self._plain(self._atom()), token.value)
            return self._integral()
        return super()._atom()

    def _plain(self, node: Node) -> Node:
        if any(name in self.pieces for name in names_in([node])):
            raise MathParseError("Não dá para conferir uma integral dentro de outra conta.")
        return node

    def _integral(self) -> Node:
        lower, upper = self._limit("_"), self._limit("^")
        end = self._matching_differential()
        if end is None:
            # O diferencial está em uma fração, como em ∫ dP/(P(K - P)).
            node = self._product()
            inside = [name for name in names_in([node]) if name in self.pieces]
            if any(self.pieces[name].kind != "differential" for name in inside):
                self._plain(node)
            integrand = coefficient_of(node, inside[0]) if len(inside) == 1 else None
            if integrand is None:
                raise MathParseError("Falta dizer em relação a quê se integra, como em dt.")
            variable = self.pieces[inside[0]].variable
        else:
            inner = _StepParser(self.tokens[self.position : end], self.dependent, self.pieces)
            integrand = inner.parse() if inner.tokens else ONE
            variable = self.tokens[end].value
            self.position = end + 1
            self.nodes += inner.nodes
            piece = self.pieces.get(integrand.name) if isinstance(integrand, Sym) else None
            if piece and piece.kind == "derivative" and piece.variable == variable:
                # A integral desfaz a derivada.
                return piece.node
        self._plain(integrand)
        if upper is not None and upper != Sym(variable):
            # ∫ de 0 a t varia com o limite de cima, qualquer que seja a letra de dentro.
            if not isinstance(upper, Sym) or contains(integrand, upper.name):
                raise MathParseError(
                    "Uma integral com limites só é conferida se o de cima for a variável, como t."
                )
            integrand, variable = _replaced(integrand, variable, upper.name), upper.name
        elif lower is not None and upper is None:
            raise MathParseError("Falta o limite de cima da integral.")
        return self._keep("integral", integrand, variable)

    def _limit(self, mark: str) -> Node | None:
        return self._plain(self._atom()) if self._accept(mark) else None

    def _matching_differential(self) -> int | None:
        depth = 0
        for index in range(self.position, len(self.tokens)):
            token = self.tokens[index]
            if token.kind == "op":
                depth += (token.value in "({[") - (token.value in ")}]")
            if depth < 0 or (depth == 0 and token.kind == "int"):
                return None
            if depth == 0 and token.kind == "diff":
                return index
        return None


def _terms(side: str, subject: Subject) -> list[Term]:
    parser = _StepParser(list(tokenize(side, subject.dependent, steps=True)), subject.dependent)
    tree = parser.parse()
    plain: list[tuple[int, Node]] = []
    terms: list[Term] = []
    for sign, node in addends(tree, 1):
        inside = [name for name in names_in([node]) if name in parser.pieces]
        if not inside:
            plain.append((sign, node))
            continue
        factor = coefficient_of(node, inside[0]) if len(inside) == 1 else None
        if factor is None:
            raise MathParseError("Escreva cada integral como uma parcela separada.")
        piece = parser.pieces[inside[0]]
        if piece.kind != "differential":
            if any(contains(factor, name) for name in (*subject.letters, piece.variable)):
                raise MathParseError(
                    f"Só constantes podem ficar fora da integral, e {to_expression(factor)} varia."
                )
            factor = piece.node if factor == ONE else Bin("*", factor, piece.node)
        whole = factor if sign > 0 else Neg(factor)
        terms.append(Term(piece.kind, _checked(whole), piece.variable))
    if plain or not terms:
        terms.append(Term("value", _checked(total_of(plain))))
    return terms


def _checked(node: Node) -> str:
    to_sympy(node)  # Recusa divisões por zero e potências grandes demais.
    return to_expression(node)


def _with_known_values(text: str, dependent: str, independent: str, order: Literal[1, 2]) -> str:
    """`P(t)` é a própria P, e `P(0)`, o valor inicial `P_0`."""

    def replaced(match: re.Match[str]) -> str:
        at, primes = match["at"], match["primes"]
        if at is None:
            return match[0]  # Um comando, como `\\exp`.
        if at == independent:
            return f"{dependent}{primes} "
        if float(at) == 0 and primes == "":
            return f"{dependent}_0 "
        if float(at) == 0 and primes == "'" and order == 2:
            return "v_0 "
        raise MathParseError(
            f"O valor da solução em um instante, como {dependent}{primes}({at}), não é conferido."
        )

    value = rf"{dependent}(?P<primes>'*)\s*\(\s*(?P<at>{independent}|\d+(?:\.\d+)?)\s*\)"
    return re.sub(rf"\\[A-Za-z]+|{value}", replaced, text)


def _mark_operators(text: str, independent: str) -> tuple[str, bool]:
    """Marca d/dt (…) e (…)', que derivam o parêntese inteiro."""
    if any(match[2] is None for match in _D_OVER.finditer(text)):
        raise MathParseError("Ponha entre parênteses o que está sendo derivado por d/dt.")
    marked = _D_OVER.sub(rf" {OPERATOR}\1 ", text)
    while primed := _PRIMED_GROUP.search(marked):
        depth = 0
        for start in range(primed.start(), -1, -1):
            depth += (marked[start] in ")]") - (marked[start] in "([")
            if depth == 0:
                break
        else:
            raise MathParseError("Falta abrir um parêntese.")
        group = marked[start : primed.start() + 1]
        marked = f"{marked[:start]} {OPERATOR}{independent} {group}{marked[primed.end() :]}"
    return marked, marked != text


def _with_pair_rates(text: str, subject: Subject) -> str:
    """Em um sistema, x' e dx/dt são a taxa de x, e dy/dx, a razão entre as duas taxas."""
    names = "".join(subject.functions)
    if _SECOND_DERIVATIVE.search(text):
        raise MathParseError("Em um sistema, só a primeira derivada de cada função é conferida.")

    def rate(name: str) -> str:
        return f"{name}_{{dot}} "

    def ratio(match: re.Match[str]) -> str:
        above, below = match[1], match[2]
        if below == subject.independent:
            return rate(above)
        return rf"\frac{{{rate(above)}}}{{{rate(below)}}}"

    over = rf"\\frac\s*\{{\s*d\s*([{names}])\s*\}}\s*\{{\s*d\s*([{''.join(subject.letters)}])\s*\}}"
    text = re.sub(over, ratio, text)
    text = re.sub(rf"\\dot\s*\{{\s*([{names}])\s*\}}", lambda m: rate(m[1]), text)
    return re.sub(rf"([{names}])'", lambda m: rate(m[1]), text)


def _is_solution(sides: list[str], dependent: str) -> bool:
    """`P = ...`, sem P do outro lado: o leitor de equações já entende."""
    if sides[0].strip() != dependent or _INTEGRAL.search(sides[1]):
        return False
    if DIFFERENTIAL in sides[1] or OPERATOR in sides[1]:
        return False
    return not contains(Parser(list(tokenize(sides[1])), dependent).parse(), dependent)


def _parse_equality(latex: str, subject: Subject) -> ParsedEquation | Relation:
    dependent, independent, order = subject.dependent, subject.independent, subject.order
    text = checked_text(latex)
    for name in subject.functions:
        text = _with_known_values(text, name, independent, order)
    text, has_operator = _mark_operators(text, independent)
    has_integral = _INTEGRAL.search(text) is not None
    if has_integral:
        text = _EMPTY_LIMIT.sub(" ", text)
    if subject.second is not None:
        text = _with_pair_rates(text, subject)
    elif (derivative := mark_derivatives(text)) is not None:
        # Em segunda ordem, uma conta com x' pode ser uma energia, e não uma equação.
        is_first_integral = order == 2 and derivative.order == 1
        if not (has_integral or has_operator or is_first_integral):
            return parse_equation(text)
        if derivative.dependent != dependent or derivative.order == 2:
            raise MathParseError(f"Use só {dependent} e a primeira derivada dela nesta conta.")
        text = derivative.text
    if has_integral:
        # Outra variável, como a de uma substituição: ∫ du/u.
        other = rf"(?<!\\)d\s*(?![{''.join(subject.letters)}])([A-Za-z])(?=\s*(?:$|[=+\-)}}]))"
        text = re.sub(other, rf" {DIFFERENTIAL}\1 ", text)
    return _first_that_makes_sense(_readings(text, subject), subject)


def _readings(text: str, subject: Subject) -> Iterator[str]:
    """`dx` é um diferencial. Se d for uma constante do modelo, também pode ser d vezes x."""
    found = list(re.finditer(rf"(?<!\\)d\s*([{''.join(subject.letters)}])", text))
    doubts = len(found) if subject.has_d and len(found) <= MAX_DOUBTS else 0
    for choice in product((True, False), repeat=doubts):
        parts, end = [], 0
        for i, match in enumerate(found):
            is_differential = i >= doubts or choice[i]
            parts += [text[end : match.start()], f" {DIFFERENTIAL}{match[1]} "]
            if not is_differential:
                parts[-1] = match[0]
            end = match.end()
        yield "".join([*parts, text[end:]])


def _first_that_makes_sense(readings: Iterator[str], subject: Subject) -> ParsedEquation | Relation:
    """Em uma conta com dx, toda parcela tem um diferencial, salvo a que é zero."""
    others: list[Relation | MathParseError] = []
    for text in readings:
        try:
            found = _read_equality(text, subject)
        except MathParseError as error:
            others.append(error)
            continue
        if isinstance(found, ParsedEquation) or found.is_even:
            return found
        others.append(found)
    usual = others[0]
    if isinstance(usual, MathParseError):
        raise usual
    return usual


def _read_equality(text: str, subject: Subject) -> ParsedEquation | Relation:
    sides = sides_of(text)
    # Em um sistema, uma função sozinha não satisfaz nada: ela é conferida como uma relação.
    if subject.second is None and _is_solution(sides, subject.dependent):
        return parse_equation(text)
    left, right = (_terms(side, subject) for side in sides)
    known = {*subject.letters, *(rate_name(name) for name in subject.functions)}
    if len(_letters([*left, *right]) - known) > MAX_PARAMETERS:
        raise MathParseError(f"A conta tem mais de {MAX_PARAMETERS} letras.")
    return Relation(left, right)


def _letters(terms: list[Term]) -> set[str]:
    return {name for term in terms for name in re.findall(r"[A-Za-z]\w*", term.expression)}


def parse_step(latex: str, subject: Subject) -> list[ParsedEquation | Relation]:
    """Lê um passo da resolução. Uma cadeia, como a = b = c, são duas igualdades."""
    if len(latex) > MAX_LATEX_LENGTH:
        raise MathParseError(f"A conta passa do limite de {MAX_LATEX_LENGTH} caracteres.")
    if r"\begin" in latex:
        raise MathParseError("Escreva uma igualdade por passo, sem chaves nem matrizes.")
    sides = _CONCLUSION.sub(" ", latex, count=1).split("=")
    if len(sides) < 2:
        raise MathParseError("Falta o sinal de igual.")
    if len(sides) > MAX_EQUALITIES + 1:
        raise MathParseError(f"Confira até {MAX_EQUALITIES} igualdades por passo.")
    return [_parse_equality(f"{left}={right}", subject) for left, right in pairwise(sides)]
