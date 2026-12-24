r"""Parser seguro de LaTeX para equações diferenciais de 1ª e 2ª ordem e funções explícitas.

O texto do usuário nunca chega a `sympify`/`parse_expr`, que usam `eval`. Ele é tokenizado,
vira uma AST própria restrita à whitelist e só então são construídos objetos SymPy.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, replace
from functools import partial
from typing import Any, Literal

import sympy as sp

MAX_LATEX_LENGTH = 500
MAX_DEPTH = 40
MAX_NODES = 200
MAX_PARAMETERS = 12
MAX_CONSTANT_EXPONENT = 64
MAX_CONSTANT = sp.Integer(10) ** 100
CLOSED_FORM_MAX_NODES = 60
# Quanto o SymPy pode trabalhar para desfazer os parênteses de uma expressão, pela conta de
# `_expansion`. (a+b)^3 custa 12; (a+b+c+d)^{20} passaria de 35 mil e de um segundo.
MAX_EXPANSION = 200

# `step` é o degrau unitário: 0 antes de zero e 1 depois, para forças que ligam e desligam.
FUNCTIONS = frozenset({"sin", "cos", "tan", "exp", "ln", "log", "sqrt", "abs", "step"})
# Como se escreve no Brasil. A partir da AST, cada função tem um nome só.
ALIASES = {"sen": "sin", "tg": "tan", "degrau": "step"}
# Soltos entre outras letras, estes nomes indicam uma função, e não um produto como s·e·n·u.
_NAMES_IN_WORDS = re.compile(
    "arcsen|arcsin|arccos|arctan|arctg|cossec|degrau|senh|sinh|cosh|tanh|cotg|tgh|sqrt|"
    "sen|sin|cos|tan|exp|log|sec|csc|cot|tg|ln"
)
GREEK = frozenset(
    "alpha beta gamma delta epsilon varepsilon zeta eta theta kappa lambda mu nu xi rho sigma "
    "tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Phi Psi Omega".split()
)

EquationType = Literal["ODE_1ST", "ODE_2ND", "EXPLICIT_FN", "SYSTEM"]


class MathParseError(ValueError):
    """Entrada inválida; a mensagem pode ser mostrada ao usuário."""


class ManyFunctionsError(MathParseError):
    """A equação tem derivadas de duas funções."""


@dataclass(frozen=True, slots=True)
class Num:
    text: str


@dataclass(frozen=True, slots=True)
class Sym:
    name: str


@dataclass(frozen=True, slots=True)
class Const:
    name: Literal["pi", "e"]


@dataclass(frozen=True, slots=True)
class Neg:
    arg: Node


@dataclass(frozen=True, slots=True)
class Bin:
    op: Literal["+", "-", "*", "/", "^"]
    left: Node
    right: Node


@dataclass(frozen=True, slots=True)
class Call:
    fn: str
    arg: Node


type Node = Num | Sym | Const | Neg | Bin | Call


@dataclass(frozen=True, slots=True)
class Parameter:
    name: str
    default: float
    min: float
    max: float
    step: float


@dataclass(frozen=True, slots=True)
class SecondEquation:
    """A outra equação de um sistema, sobre a segunda função."""

    dependent_var: str
    rhs_expression: str


@dataclass(frozen=True, slots=True)
class ParsedEquation:
    equation_type: EquationType
    dependent_var: str
    independent_var: str
    rhs_expression: str
    analytic_closed_form: str | None
    detected_parameters: list[Parameter]
    # A equação com a derivada isolada, em LaTeX; `None` se ela já foi escrita assim.
    isolated_latex: str | None = None
    # Só em um sistema.
    second: SecondEquation | None = None

    @property
    def expressions(self) -> str:
        """O lado direito, ou os dois, se for um sistema."""
        parts = [self.rhs_expression, *([self.second.rhs_expression] if self.second else [])]
        return "; ".join(parts)


# --------------------------------------------------------------------------- normalização


def _initial_value(match: re.Match[str]) -> str:
    return match[1] or f"{match[2]}_0"


_REPLACEMENTS: list[tuple[re.Pattern[str], str | Callable[[re.Match[str]], str]]] = [
    (re.compile(r"\\(?:mleft|mright|left|right|displaystyle|bigl|bigr|big|Big)(?![A-Za-z])"), ""),
    (re.compile(r"\\(?:quad|qquad)(?![A-Za-z])|\\[,;:! ]|~|&"), " "),
    (re.compile(r"\\(?:dfrac|tfrac)(?![A-Za-z])"), r"\\frac"),
    (re.compile(r"\\(?:mathrm|operatorname|text|mathit)\s*\{\s*([A-Za-z]+)\s*\}"), r"\\op{\1}"),
    (re.compile(r"\\operatorname\s*\{\s*(\\op\{[A-Za-z]+\})\s*\}"), r"\1"),
    # O degrau nos livros: 𝒰(t - a), em Zill, ou H(t - a), de Heaviside.
    (re.compile(r"\\(?:mathcal|mathscr)\s*\{\s*U\s*\}|\\op\{H\}(?=\s*\()"), r"\\op{degrau}"),
    (re.compile(r"\\op\{d\}|\\differentialD(?![A-Za-z])"), "d"),
    (re.compile(r"\\op\{e\}|\\exponentialE(?![A-Za-z])"), "e"),
    (re.compile(r"\\[lr]vert(?![A-Za-z])"), "|"),
    (re.compile(r"\^\s*\{\s*\\prime\s*\\prime\s*\}|\^?\s*\{?\\doubleprime\}?"), "''"),
    (re.compile(r"\^\s*\{\s*\\prime\s*\}|\^\s*\\prime(?![A-Za-z])|\\prime(?![A-Za-z])|’"), "'"),
    # Vírgula decimal. Nenhuma função aceita dois argumentos, então ela não tem outro sentido.
    (re.compile(r"(\d)\s*(?:\{,\}|,)\s*(\d)"), r"\1.\2"),
    # P0 é o valor inicial, não P vezes zero. A primeira alternativa preserva comandos.
    (re.compile(r"(\\[A-Za-z]+)|([A-Za-z])0(?![\d.])"), _initial_value),
    (re.compile("−"), "-"),
    (re.compile("∫"), r"\\int "),
]


def normalize(latex: str) -> str:
    text = latex.strip().strip("$").strip()
    for pattern, replacement in _REPLACEMENTS:
        text = pattern.sub(replacement, text)
    return text.strip()


_LHS_EXPLICIT = re.compile(r"([A-Za-z])(?:\(([A-Za-z])\))?")


def _without_outer_braces(text: str) -> str:
    """Tira chaves que envolvem o texto todo, como em `{\\frac{dP}{dt}}`, comuns na saída do OCR."""
    while text.startswith("{") and text.endswith("}"):
        depth = 0
        for position, char in enumerate(text):
            depth += (char == "{") - (char == "}")
            if depth == 0 and position < len(text) - 1:
                return text
        text = text[1:-1]
    return text


def _parse_function_name(lhs: str) -> tuple[str, str | None]:
    """`P(t)` ou só `P`: a função e, se escrita, a variável dela."""
    compact = _without_outer_braces(re.sub(r"\s+", "", lhs))
    if match := _LHS_EXPLICIT.fullmatch(compact):
        return match[1], match[2]
    raise MathParseError(
        "Lado esquerdo não reconhecido. Use, por exemplo, dP/dt = ..., y' = ... ou P(t) = ..."
    )


# --------------------------------------------------------------------------- tokenização

_TOKEN = re.compile(
    r"\s*(?:(?P<num>\d+(?:\.\d+)?|\.\d+)"
    r"|(?P<op_name>\\op\{[A-Za-z]+\})"
    r"|(?P<cmd>\\[A-Za-z]+)"
    r"|(?P<word>[A-Za-z]+)"
    r"|(?P<sym>[-+*/^_(){}\[\]|]))"
)
_OPERATOR_COMMANDS = {"cdot": "*", "times": "*", "ast": "*", "div": "/"}


@dataclass(frozen=True, slots=True)
class Token:
    # As três últimas só aparecem nos passos de uma resolução: ∫, dt e o operador d/dt.
    kind: Literal["num", "sym", "fn", "const", "op", "frac", "int", "diff", "deriv"]
    value: str


# Derivadas, trocadas por um caractere antes da leitura. São de uso privado do Unicode: o texto do
# usuário não pode contê-las.
_SECOND, _FIRST = "\ue002", "\ue001"
# Nos passos: dt e d/dt, cada um seguido da letra da variável.
DIFFERENTIAL, OPERATOR = "\ue003", "\ue004"
_TWO = r"\^\s*(?:\{\s*2\s*\}|2)\s*"
_Y = r"(?P<y>[A-Za-z])\s*"
_T = r"(?P<t>[A-Za-z])\s*"
_OF = r"(?:\(\s*(?P<of>[A-Za-z])\s*\)\s*)?"
# No editor, quem digita LdI/dt põe o L dentro da fração.
_FACTOR = r"(?P<factor>-?(?:\\[A-Za-z]+|[A-Za-z0-9_.\s])*?)"
# A segunda derivada vem antes: y'' também contém y'.
_DERIVATIVES = [
    (mark, re.compile(form))
    for mark, forms in (
        (
            _SECOND,
            [
                rf"\\frac\s*\{{\s*{_FACTOR}d\s*{_TWO}{_Y}{_OF}\}}\s*\{{\s*d\s*{_T}{_TWO}\}}",
                rf"\\frac\s*\{{\s*d\s*{_TWO}\}}\s*\{{\s*d\s*{_T}{_TWO}\}}\s*{_Y}{_OF}",
                rf"{_Y}'\s*'\s*{_OF}",
                rf"\\ddot\s*\{{?\s*{_Y}\}}?\s*{_OF}",
            ],
        ),
        (
            _FIRST,
            [
                rf"\\frac\s*\{{\s*{_FACTOR}d\s*{_Y}{_OF}\}}\s*\{{\s*d\s*{_T}\}}",
                rf"\\frac\s*\{{\s*d\s*\}}\s*\{{\s*d\s*{_T}\}}\s*{_Y}{_OF}",
                rf"d\s*{_Y}{_OF}/\s*d\s*{_T}",
                rf"{_Y}'\s*{_OF}",
                rf"\\dot\s*\{{?\s*{_Y}\}}?\s*{_OF}",
            ],
        ),
    )
    for form in forms
]
_GREEK_NAME = "|".join(sorted(GREEK, key=len, reverse=True))
_GREEK_FUNCTION = re.compile(
    rf"\\(?:{_GREEK_NAME})\s*'|\\d?dot\s*\{{?\s*\\(?:{_GREEK_NAME})"
    rf"|\{{\s*d\s*(?:{_TWO})?\\(?:{_GREEK_NAME})"
)


def rate_name(dependent: str) -> str:
    """Nome da primeira derivada nas expressões devolvidas ao cliente."""
    return f"{dependent}_dot"


@dataclass(frozen=True, slots=True)
class Differential:
    """Equação diferencial com as derivadas já marcadas."""

    text: str
    order: Literal[1, 2]
    dependent: str
    # `None` quando a notação não a mostra, como em y'.
    independent: str | None
    # Como mostrar a derivada mais alta e a primeira, na notação de quem escreveu.
    latex: tuple[str, str]


def _notation(written: str, y: str, t: str | None) -> tuple[str, str]:
    if re.search(r"\\d?dot", written):
        return rf"\ddot{{{y}}}", rf"\dot{{{y}}}"
    if "'" in written or t is None:
        return f"{y}''", f"{y}'"
    return rf"\frac{{d^{{2}}{y}}}{{d{t}^{{2}}}}", rf"\frac{{d{y}}}{{d{t}}}"


def _marked(mark: str, match: re.Match[str]) -> str:
    factor = (match.groupdict().get("factor") or "").strip()
    return f" ({factor} {mark}) " if factor else f" {mark} "


def mark_derivatives(text: str) -> Differential | None:
    """Troca as derivadas por marcas; `None` se não há nenhuma."""
    if _GREEK_FUNCTION.search(text):
        raise MathParseError("Use uma letra comum, como x ou y, para a função.")
    found: list[tuple[str, re.Match[str]]] = []
    for mark, form in _DERIVATIVES:
        found += [(mark, match) for match in form.finditer(text)]
        text = form.sub(partial(_marked, mark), text)
    if not found:
        return None
    if len({match["y"] for _, match in found}) > 1:
        raise ManyFunctionsError("Use uma única função incógnita na equação.")
    variables = {m.groupdict().get("t") or m["of"] for _, m in found} - {None}
    if len(variables) > 1:
        raise MathParseError("Derive sempre em relação à mesma variável.")
    mark, highest = found[0]
    dependent, independent = highest["y"], next(iter(variables), None)
    second, first = _notation(highest[0], dependent, independent)
    order: Literal[1, 2] = 2 if mark == _SECOND else 1
    return Differential(
        text, order, dependent, independent, (second if order == 2 else first, first)
    )


def tokenize(text: str, dependent: str = "", *, steps: bool = False) -> Iterator[Token]:
    position = 0
    text = text.rstrip()
    while position < len(text):
        if steps and (mark := text[position:].lstrip()[:1]) in (DIFFERENTIAL, OPERATOR):
            position = text.index(mark, position) + 2
            yield Token("diff" if mark == DIFFERENTIAL else "deriv", text[position - 1])
            continue
        if dependent and (mark := text[position:].lstrip()[:1]) in (_FIRST, _SECOND):
            position = text.index(mark, position) + 1
            yield Token("sym", rate_name(dependent) + ("" if mark == _FIRST else "2"))
            continue
        match = _TOKEN.match(text, position)
        if match is None:
            raise MathParseError(f"Caractere não permitido: {text[position:].strip()[:1]!r}.")
        position = match.end()
        value = match.group(match.lastgroup or 0)
        match match.lastgroup:
            case "num":
                if len(value) > 20:
                    raise MathParseError("Número com dígitos demais.")
                yield Token("num", f"0{value}" if value.startswith(".") else value)
            case "sym":
                yield Token("op", value)
            case "op_name":
                yield from _word_tokens(value[4:-1], strict=True, before_paren=False)
            case "cmd" if steps and value == r"\int":
                yield Token("int", "int")
            case "cmd":
                yield _command_token(value[1:])
            case _:
                before_paren = text[position:].lstrip().startswith("(")
                yield from _word_tokens(value, strict=False, before_paren=before_paren)


def _command_token(name: str) -> Token:
    if name == "frac":
        return Token("frac", name)
    if name in _OPERATOR_COMMANDS:
        return Token("op", _OPERATOR_COMMANDS[name])
    if name == "pi":
        return Token("const", "pi")
    if name in FUNCTIONS or name in ALIASES:
        return Token("fn", ALIASES.get(name, name))
    if name in GREEK:
        return Token("sym", name)
    raise MathParseError(f"Comando LaTeX não permitido: \\{name}.")


def _word_tokens(word: str, *, strict: bool, before_paren: bool) -> Iterator[Token]:
    if word in FUNCTIONS or word in ALIASES:
        yield Token("fn", ALIASES.get(word, word))
        return
    if word == "pi":
        yield Token("const", "pi")
        return
    if not strict and (found := _NAMES_IN_WORDS.search(word)):
        name = found[0]
        if name in FUNCTIONS or name in ALIASES:
            raise MathParseError(
                f"“{word}” parece ter a função {name}. Separe-a, como em {name}(x), "
                "ou ponha · entre as letras, se for um produto."
            )
        raise MathParseError(f"Função não permitida: {name}.")
    # `rP(...)` é produto; uma palavra maior antes de parênteses parece chamada de função.
    if len(word) > 1 and (strict or (before_paren and len(word) > 2)):
        raise MathParseError(f"Função não permitida: {word}.")
    for letter in word:
        yield Token("const", "e") if letter == "e" else Token("sym", letter)


# --------------------------------------------------------------------------- análise sintática


UNCLEAR_SLASH = (
    "Depois de uma barra, não dá para saber onde o denominador acaba. "
    "Use uma fração ou parênteses, como em 1/(2x)."
)
# O que vem depois do argumento de uma função escrita sem parênteses, como em `\ln P dP`.
_ENDS = {"fn", "int", "diff"}


class Parser:
    def __init__(self, tokens: list[Token], dependent: str) -> None:
        self.tokens = tokens
        self.dependent = dependent
        self.position = 0
        self.depth = 0
        self.nodes = 0
        self.closers: list[str] = []

    def parse(self) -> Node:
        node = self._sum()
        if (token := self._peek()) is not None:
            raise MathParseError(f"Símbolo inesperado: {token.value!r}.")
        return node

    def _peek(self, offset: int = 0) -> Token | None:
        index = self.position + offset
        return self.tokens[index] if index < len(self.tokens) else None

    def _is_op(self, value: str, offset: int = 0) -> bool:
        return self._peek(offset) == Token("op", value)

    def _accept(self, value: str) -> bool:
        if self._is_op(value):
            self.position += 1
            return True
        return False

    def _expect(self, value: str) -> None:
        if not self._accept(value):
            raise MathParseError(f"Era esperado {value!r}.")

    def _node[T: (Num, Sym, Const, Neg, Bin, Call)](self, node: T) -> T:
        self.nodes += 1
        if self.nodes > MAX_NODES:
            raise MathParseError("Expressão complexa demais.")
        return node

    def _group(self, closer: str) -> Node:
        self.closers.append(closer)
        node = self._sum()
        self._expect(closer)
        self.closers.pop()
        return node

    def _sum(self) -> Node:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise MathParseError("Expressão com aninhamento profundo demais.")
        negative = False
        while self._is_op("-") or self._is_op("+"):
            negative ^= self._accept("-") or not self._accept("+")
        node = self._product()
        if negative:
            node = self._node(Neg(node))
        while True:
            if self._accept("+"):
                node = self._node(Bin("+", node, self._product()))
            elif self._accept("-"):
                node = self._node(Bin("-", node, self._product()))
            else:
                self.depth -= 1
                return node

    def _product(self) -> Node:
        node = self._power()
        while True:
            if self._accept("*"):
                node = self._node(Bin("*", node, self._signed_power()))
            elif self._accept("/"):
                node = self._node(Bin("/", node, self._signed_power()))
                # Em Gm/4x², quem escreve põe o x² no denominador, e a regra o deixa fora.
                following = self._peek() if self._starts_factor() else None
                if following is not None and following.kind != "diff":
                    raise MathParseError(UNCLEAR_SLASH)
            elif self._starts_factor():
                node = self._node(Bin("*", node, self._power()))
            else:
                return node

    def _signed_power(self) -> Node:
        if self._accept("-"):
            return self._node(Neg(self._power()))
        return self._power()

    def _starts_factor(self) -> bool:
        token = self._peek()
        if token is None:
            return False
        if token.kind != "op":
            return True
        if token.value == "|":
            return not (self.closers and self.closers[-1] == "|")
        return token.value in "({["

    def _power(self) -> Node:
        base = self._atom()
        if self._accept("^"):
            return self._node(Bin("^", base, self._exponent()))
        return base

    def _exponent(self) -> Node:
        if self._accept("{"):
            return self._group("}")
        # `x^10` digitado sem chaves é lido como potência 10, não como x^1 * 0.
        if self._accept("-"):
            return self._node(Neg(self._atom()))
        return self._atom()

    def _atom(self) -> Node:
        token = self._peek()
        if token is None:
            raise MathParseError("Expressão incompleta.")
        self.position += 1
        match token.kind:
            case "num":
                return self._node(Num(token.value))
            case "const":
                return self._node(Const("pi" if token.value == "pi" else "e"))
            case "frac":
                numerator = self._braced()
                return self._node(Bin("/", numerator, self._braced()))
            case "fn":
                return self._call(token.value)
            case "sym":
                return self._symbol(token.value)
        for opener, closer in (("(", ")"), ("{", "}"), ("[", "]")):
            if token.value == opener:
                return self._group(closer)
        if token.value == "|":
            return self._node(Call("abs", self._group("|")))
        raise MathParseError(f"Símbolo inesperado: {token.value!r}.")

    def _braced(self) -> Node:
        if self._accept("{"):
            return self._group("}")
        token = self._peek()
        # `\frac12`: cada argumento sem chaves consome um único dígito.
        if token is not None and token.kind == "num" and token.value.isdigit():
            head, tail = token.value[0], token.value[1:]
            if tail:
                self.tokens[self.position] = Token("num", tail)
            else:
                self.position += 1
            return self._node(Num(head))
        return self._atom()

    def _symbol(self, name: str) -> Node:
        if self._accept("_"):
            name = f"{name}_{self._subscript()}"
        elif name == self.dependent and self._is_op("(") and self._is_op(")", 2):
            argument = self._peek(1)
            if argument is not None and argument.kind == "sym":
                self.position += 3  # P(t) no lado direito é a própria P
        return self._node(Sym(name))

    def _subscript(self) -> str:
        parts: list[str] = []
        braced = self._accept("{")
        while (token := self._peek()) is not None and token.kind in {"num", "sym", "const", "fn"}:
            parts.append(token.value)
            self.position += 1
            if not braced:
                break
        if braced:
            self._expect("}")
        name = "".join(parts)
        if not name or len(name) > 12 or not name.isalnum():
            raise MathParseError("Índice inválido.")
        return name

    def _call(self, fn: str) -> Node:
        base: Node | None = None
        power: Node | None = None
        if fn == "sqrt" and self._accept("["):
            index = self._group("]")
            radicand = self._braced()
            root = self._node(Bin("/", self._node(Num("1")), index))
            return self._node(Bin("^", radicand, root))
        if fn == "log" and self._accept("_"):
            base = self._braced()
        if self._accept("^"):
            power = self._exponent()
            if isinstance(power, Neg):
                raise MathParseError(f"Use a função inversa por extenso em vez de {fn}^-1.")
        argument = self._argument()
        node: Node
        if base is not None:
            numerator = self._node(Call("ln", argument))
            node = self._node(Bin("/", numerator, self._node(Call("ln", base))))
        else:
            node = self._node(Call(fn, argument))
        return node if power is None else self._node(Bin("^", node, power))

    def _argument(self) -> Node:
        for opener, closer in (("(", ")"), ("{", "}")):
            if self._accept(opener):
                return self._group(closer)
        if not self._starts_factor():
            raise MathParseError("Falta o argumento da função, como em sen(x).")
        # `\sin 2t`: sem parênteses, o argumento vai até o próximo operador ou função.
        node = self._power()
        while self._starts_factor() and (token := self._peek()) and token.kind not in _ENDS:
            node = self._node(Bin("*", node, self._power()))
        return node


# --------------------------------------------------------------------------- saída

_PRECEDENCE = {"+": 1, "-": 1, "*": 2, "/": 2, "^": 4}


def _precedence(node: Node) -> int:
    match node:
        case Bin(op=op):
            return _PRECEDENCE[op]
        case Neg():
            return 1
        case _:
            return 5


def to_expression(node: Node) -> str:
    """Serializa a AST na gramática aceita por `frontend/src/engine/evaluator.ts`."""

    def wrap(child: Node, *, minimum: int) -> str:
        text = to_expression(child)
        return text if _precedence(child) >= minimum else f"({text})"

    match node:
        case Num(text=text):
            return text
        case Sym(name=name) | Const(name=name):
            return name
        case Call(fn=fn, arg=arg):
            return f"{fn}({to_expression(arg)})"
        case Neg(arg=arg):
            return f"-{wrap(arg, minimum=2)}"
        case Bin(op="^", left=left, right=right):
            return f"{wrap(left, minimum=5)}^{wrap(right, minimum=5)}"
        case Bin(op=op, left=left, right=right):
            level = _PRECEDENCE[op]
            return f"{wrap(left, minimum=level)} {op} {wrap(right, minimum=level + 1)}"


def walk(node: Node) -> Iterator[Node]:
    yield node
    match node:
        case Neg(arg=arg) | Call(arg=arg):
            yield from walk(arg)
        case Bin(left=left, right=right):
            yield from walk(left)
            yield from walk(right)


def to_latex(node: Node, names: dict[str, str]) -> str:
    """Como a pessoa escreveria à mão. `names` traz a notação da derivada."""

    def wrap(child: Node, *, minimum: int) -> str:
        text = to_latex(child, names)
        return text if _precedence(child) >= minimum else rf"\left({text}\right)"

    match node:
        case Num(text=text):
            return text.replace(".", "{,}")
        case Const(name=name):
            return r"\pi" if name == "pi" else "e"
        case Sym(name=name):
            if name in names:
                return names[name]
            letter, _, index = name.partition("_")
            shown = f"\\{letter} " if letter in GREEK else letter
            return f"{shown}_{{{index}}}" if index else shown
        case Call(fn="abs", arg=arg):
            return rf"\left|{to_latex(arg, names)}\right|"
        case Call(fn="sqrt", arg=arg):
            return rf"\sqrt{{{to_latex(arg, names)}}}"
        case Call(fn="exp", arg=arg):
            return f"e^{{{to_latex(arg, names)}}}"
        case Call(fn="step", arg=arg):
            return rf"\operatorname{{degrau}}\left({to_latex(arg, names)}\right)"
        case Call(fn=fn, arg=arg):
            return rf"\{fn}\left({to_latex(arg, names)}\right)"
        case Neg(arg=arg):
            return f"-{wrap(arg, minimum=2)}"
        case Bin(op="/", left=left, right=right):
            return rf"\frac{{{to_latex(left, names)}}}{{{to_latex(right, names)}}}"
        case Bin(op="^", left=left, right=right):
            return f"{wrap(left, minimum=5)}^{{{to_latex(right, names)}}}"
        case Bin(op="*", left=left, right=right):
            factor = wrap(right, minimum=3 if isinstance(right, Bin) and right.op == "*" else 2)
            # 2 · 3 sem o ponto seria 23.
            separator = r" \cdot " if factor[0].isdigit() else " "
            return f"{wrap(left, minimum=2)}{separator}{factor}"
        case Bin(op=op, left=left, right=right):
            return f"{wrap(left, minimum=1)} {op} {wrap(right, minimum=2)}"


# --------------------------------------------------------------------------- derivada isolada

ONE = Num("1")
CANNOT_ISOLATE = "Não foi possível isolar a derivada: ela precisa aparecer só multiplicada."


def contains(node: Node, name: str) -> bool:
    return any(isinstance(n, Sym) and n.name == name for n in walk(node))


def addends(node: Node, sign: int) -> Iterator[tuple[int, Node]]:
    """Parcelas de uma soma, cada uma com o próprio sinal."""
    match node:
        case Neg(arg=arg):
            yield from addends(arg, -sign)
        case Bin(op="+" | "-" as op, left=left, right=right):
            yield from addends(left, sign)
            yield from addends(right, sign if op == "+" else -sign)
        case Num(text=text) if float(text) == 0:
            return
        case _:
            yield sign, node


def total_of(addends: Sequence[tuple[int, Node]]) -> Node:
    node: Node | None = None
    for sign, addend in addends:
        if node is None:
            node = addend if sign > 0 else Neg(addend)
        else:
            node = Bin("+" if sign > 0 else "-", node, addend)
    return node or Num("0")


def coefficient_of(node: Node, name: str) -> Node | None:
    """O que multiplica `name` em um produto; `None` se ele não for um fator simples."""
    match node:
        case Sym(name=found) if found == name:
            return ONE
        case Neg(arg=arg) if (inner := coefficient_of(arg, name)) is not None:
            return Neg(inner)
        case Bin(op="*", left=left, right=right):
            if not contains(right, name) and (inner := coefficient_of(left, name)) is not None:
                return right if inner == ONE else Bin("*", inner, right)
            if not contains(left, name) and (inner := coefficient_of(right, name)) is not None:
                return left if inner == ONE else Bin("*", left, inner)
        case Bin(op="/", left=left, right=right) if not contains(right, name):
            if (inner := coefficient_of(left, name)) is not None:
                return Bin("/", inner, right)
    return None


def _isolate(left: Node, right: Node, name: str) -> Node | None:
    """Passa os outros termos para o outro lado e divide pelo que multiplica a derivada.

    Trabalha sobre o que a pessoa escreveu, para ela reconhecer cada parte. `None` se a derivada
    aparece mais de uma vez ou dentro de um parêntese.
    """
    with_it, other = (left, right) if contains(left, name) else (right, left)
    same_side = list(addends(with_it, 1))
    chosen = [(sign, node) for sign, node in same_side if contains(node, name)]
    if contains(other, name) or len(chosen) != 1:
        return None
    sign, term = chosen[0]
    coefficient = coefficient_of(term, name)
    if coefficient is None:
        return None
    while isinstance(coefficient, Neg):
        sign, coefficient = -sign, coefficient.arg
    if to_sympy(coefficient) == 0:
        raise MathParseError(CANNOT_ISOLATE)
    moved = [(-s, node) for s, node in same_side if not contains(node, name)]
    total = total_of([(s * sign, node) for s, node in [*addends(other, 1), *moved]])
    if total == Num("0") or coefficient == ONE:
        return total
    if isinstance(coefficient, Bin) and coefficient.op == "/":
        # Dividir por 1/P é multiplicar por P.
        total = Bin("*", total, coefficient.right)
        return total if coefficient.left == ONE else Bin("/", total, coefficient.left)
    return Bin("/", total, coefficient)


def _expansion(expression: Any) -> tuple[int, int]:
    """Parcelas da expressão sem parênteses e o maior trabalho para chegar a elas.

    É medido sobre o SymPy, e não sobre o texto, porque ele junta potências: ((a+b)^{40})^{40} já
    chega aqui com expoente 1600.
    """
    if not expression.args:
        return 1, 1
    parts = [_expansion(part) for part in expression.args]
    sizes = [size for size, _ in parts]
    work = max(work for _, work in parts)
    if expression.is_Add:
        size = sum(sizes)
    elif expression.is_Mul:
        size = math.prod(sizes)
    elif expression.is_Pow and sizes[0] > 1:
        # Em (a+b)^{n+3}, só o 3 desfaz o parêntese.
        power = math.ceil(abs(expression.exp.as_coeff_Add()[0]))
        size = math.comb(sizes[0] + power - 1, power)
        return size, max(work, size * power)
    else:
        size = 1
    return size, max(work, size)


def _is_expandable(expression: Any) -> bool:
    return _expansion(expression)[1] <= MAX_EXPANSION


def _solve(left: Node, right: Node, name: str) -> Any:
    """Isola a derivada por álgebra, quando ela está em um parêntese, como em 2(y' + y) = x."""
    derivative = _symbol(name)
    joined = to_sympy(left) - to_sympy(right)
    if not _is_expandable(joined):
        raise MathParseError("Equação complexa demais para isolar a derivada.")
    difference = sp.expand(joined)
    slope = difference.coeff(derivative, 1)
    rest = difference.subs(derivative, 0)
    if (
        slope == 0
        or slope.has(derivative)
        or sp.expand(difference - slope * derivative - rest) != 0
    ):
        raise MathParseError(CANNOT_ISOLATE)
    return sp.expand(-rest / slope)


_SYMPY_FUNCTIONS: dict[str, Any] = {
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "exp": sp.exp,
    "ln": sp.log,
    "log": lambda x: sp.log(x) / sp.log(10),
    "sqrt": sp.sqrt,
    "abs": sp.Abs,
    "step": sp.Heaviside,
}


def _symbol(name: str) -> Any:
    """Um número real, que pode ser negativo. Supor o contrário trocaria |x| por x."""
    return sp.Symbol(name, real=True)


def to_sympy(node: Node) -> Any:
    match node:
        case Num(text=text):
            return sp.Rational(text)
        case Sym(name=name):
            return _symbol(name)
        case Const(name=name):
            return sp.pi if name == "pi" else sp.E
        case Neg(arg=arg):
            return -to_sympy(arg)
        case Call(fn=fn, arg=arg):
            return _checked(_SYMPY_FUNCTIONS[fn](to_sympy(arg)))
        case Bin(op=op, left=left, right=right):
            a, b = to_sympy(left), to_sympy(right)
            match op:
                case "+":
                    return a + b
                case "-":
                    return a - b
                case "*":
                    return _checked(a * b)
                case "/":
                    if b == 0:
                        raise MathParseError("Divisão por zero.")
                    return _checked(a / b)
                case "^":
                    # Sem este limite, 9^9^9 faria o SymPy calcular um inteiro gigantesco.
                    if b.is_Rational and abs(b) > MAX_CONSTANT_EXPONENT:
                        raise MathParseError(
                            f"Expoente constante acima de {MAX_CONSTANT_EXPONENT}."
                        )
                    return _checked(a**b)


def _checked(value: Any) -> Any:
    if value.has(sp.zoo, sp.nan, sp.oo):
        raise MathParseError("A expressão tem um valor indefinido.")
    if value.is_Rational and (abs(value.p) > MAX_CONSTANT or value.q > MAX_CONSTANT):
        raise MathParseError("Constante numérica fora do limite.")
    return value


# --------------------------------------------------------------------------- forma fechada


def _render(expression: Any) -> str | None:
    if expression.has(sp.I, sp.zoo, sp.nan):
        return None
    # O SymPy escreve o número de Euler como E, que aqui seria uma letra qualquer.
    expression = expression.xreplace({sp.E: sp.Symbol("e")})
    text = str(expression).replace("**", "^").replace("log(", "ln(").replace("Abs(", "abs(")
    text = text.replace("Heaviside(", "step(")
    if not FUNCTIONS.issuperset(re.findall(r"(\w+)\(", text)):
        return None
    return text if re.fullmatch(r"[\w\s+\-*/^().]+", text) else None


def _wrapped(text: str) -> str:
    return text if re.fullmatch(r"\w+", text) else f"({text})"


def _accumulated(rate: Any, t: Any) -> Any | None:
    """Integral da taxa de 0 a t, por tabela; `None` se algum termo não estiver nela."""
    total: Any = sp.Integer(0)
    for term in sp.Add.make_args(sp.expand(rate)):
        factor, core = term.as_independent(t, as_Add=False)
        if core == 1:
            primitive = t
        elif core == t or (core.is_Pow and core.base == t and core.exp.is_Integer and core.exp > 0):
            primitive = core * t / (sp.degree(core, t) + 1)
        elif core.func in (sp.sin, sp.cos, sp.exp):
            speed = sp.diff(core.args[0], t)
            if speed == 0 or speed.has(t):
                return None
            outer = {sp.sin: lambda x: -sp.cos(x), sp.cos: sp.sin, sp.exp: sp.exp}[core.func]
            primitive = outer(core.args[0]) / speed
        else:
            return None
        total += factor * (primitive - primitive.subs(t, 0))
    return total


def _linear_form(rhs: Any, y: Any, t: Any) -> str | None:
    """`y' = ay + b`, com a e b constantes, ou `y' = a(t)y`: decaimento, resfriamento, mistura."""
    slope, constant = sp.Poly(rhs, y).all_coeffs()
    y0 = f"{y.name}0"
    if constant == 0:
        total = _accumulated(slope, t)
        exponent = None if total is None else _render(sp.factor(total))
        return None if exponent is None else f"{y0} * exp({exponent})"
    if slope.has(t) or constant.has(t):
        return None
    level, rate = _render(sp.cancel(-constant / slope)), _render(sp.factor(slope))
    if level is None or rate is None:
        return None
    level = _wrapped(level)
    return f"{level} + ({y0} - {level}) * exp({_wrapped(rate)} * {t.name})"


def _two_roots_form(rhs: Any, y: Any, t: Any) -> str | None:
    """`y' = k(y - a)(y - b)`: reação entre duas substâncias."""
    if rhs.has(t):
        return None
    _, factors = sp.factor_list(rhs, y)
    linear = [factor for factor, power in factors if power == 1 and sp.degree(factor, y) == 1]
    if len(linear) != 2:
        return None
    first, second = (sp.cancel(-f.coeff(y, 0) / f.coeff(y, 1)) for f in map(sp.expand, linear))
    speed = sp.factor(sp.Poly(rhs, y).LC() * (first - second))
    texts = [_render(value) for value in (first, second, speed)]
    if None in texts:
        return None
    a, b, rate = (_wrapped(str(text)) for text in texts)
    y0 = f"{y.name}0"
    growth = f"(({y0} - {a}) / ({y0} - {b}) * exp({rate} * {t.name}))"
    return f"({a} - {b} * {growth}) / (1 - {growth})"


def closed_form(rhs: Any, dependent: str, independent: str) -> str | None:
    """Solução exata das famílias linear, de duas raízes, logística e de Gompertz.

    O valor inicial aparece como `<dep>0`.

    A taxa pode variar no tempo, r(t), pois a EDO continua separável e basta trocar r*t pela
    integral de r. A capacidade precisa ser constante.

    A busca é feita com y > 0 e t > 0. Se a equação tem |y|, a fórmula só vale enquanto y não troca
    de sinal; e a que explode só vale até lá. Isso depende do valor inicial, que só a interface
    conhece: é `validUntil`, em `frontend/src/engine/verify.ts`, que decide até onde mostrá-la.
    """
    y, t = sp.Symbol(dependent, positive=True), sp.Symbol(independent, positive=True)
    rhs = rhs.subs({_symbol(dependent): y, _symbol(independent): t})
    y0 = f"{dependent}0"
    if not rhs.has(y) or y0 in {s.name for s in rhs.free_symbols}:
        return None
    if any(p.exp.is_Rational and abs(p.exp) > 3 for p in rhs.atoms(sp.Pow)):
        return None
    if not _is_expandable(rhs):
        return None
    try:
        return _known_solution(rhs, y, t)
    except sp.PolynomialError:
        # Um coeficiente como a^b ou e^{-c}, que o SymPy não trata como número.
        return None


def _known_solution(rhs: Any, y: Any, t: Any) -> str | None:
    y0 = f"{y.name}0"
    expanded = sp.expand(rhs)
    if expanded.is_polynomial(y):
        degree = sp.degree(expanded, y)
        if degree == 1:
            return _linear_form(expanded, y, t)
        if degree == 2 and expanded.subs(y, 0) != 0:
            return _two_roots_form(expanded, y, t)

    log_y = sp.Dummy("log_y")
    per_capita = sp.expand(sp.expand_log(sp.expand(rhs / y)))
    for variable, kind in ((y, "logistic"), (log_y, "gompertz")):
        linear = per_capita.subs(sp.log(y), log_y)
        if linear.has(y if variable is log_y else log_y) or not linear.is_polynomial(variable):
            continue
        poly = sp.Poly(linear, variable)
        if poly.degree() != 1:
            continue
        slope, constant = poly.all_coeffs()
        if constant == 0 and kind == "logistic":
            return None
        rate = sp.factor(constant if kind == "logistic" else -slope)
        ratio = sp.cancel(-constant / slope)
        if ratio.has(t):
            return None
        if rate.has(t):
            total = _accumulated(rate, t)
            exponent = None if total is None else _render(total)
        else:
            exponent = _render(rate)
            if exponent is not None:
                exponent = f"{_wrapped(exponent)} * {t.name}"
        capacity = _render(ratio if kind == "logistic" else sp.simplify(sp.exp(ratio)))
        if exponent is None or capacity is None:
            return None
        k = _wrapped(capacity)
        decay = f"exp(-({exponent}))" if rate.has(t) else f"exp(-{exponent})"
        if kind == "logistic":
            return f"{k} / (1 + (({k} - {y0}) / {y0}) * {decay})"
        return f"{k} * exp(ln({y0} / {k}) * {decay})"
    return None


# --------------------------------------------------------------------------- parâmetros

_KNOWN_PARAMETERS = {
    "r": Parameter("r", 0.5, 0, 3, 0.01),
    "K": Parameter("K", 100, 1, 500, 1),
    "h": Parameter("h", 5, 0, 50, 0.1),
    "a": Parameter("a", 0.3, 0, 0.99, 0.01),
    "w": Parameter("w", 1, 0, 10, 0.1),
    "omega": Parameter("omega", 1, 0, 10, 0.1),
    # Massa: negativa ou nula não faz sentido e dividiria por zero.
    "m": Parameter("m", 1, 0.1, 20, 0.1),
}


def _parameters(names: list[str]) -> list[Parameter]:
    known = [parameter for name, parameter in _KNOWN_PARAMETERS.items() if name in names]
    others = [
        Parameter(name, 10, 0.1, 500, 0.1)
        if name.endswith("_0")
        else Parameter(name, 1, -10, 10, 0.1)
        for name in names
        if name not in _KNOWN_PARAMETERS
    ]
    return known + others


def _independent(explicit: str | None, dependent: str, symbols: list[str]) -> str:
    if explicit is not None:
        return explicit
    return next((v for v in ("t", "x") if v in symbols and v != dependent), "t")


def names_in(trees: Sequence[Node]) -> list[str]:
    """Letras da equação, na ordem em que aparecem."""
    found = (n.name for tree in trees for n in walk(tree) if isinstance(n, Sym))
    return list(dict.fromkeys(found))


def _check_names(dependent: str, independent: str, parameters: list[str]) -> None:
    if dependent == independent or "e" in (dependent, independent):
        raise MathParseError("Escolha letras diferentes para as variáveis, exceto 'e'.")
    if len(parameters) > MAX_PARAMETERS:
        raise MathParseError(f"A equação tem mais de {MAX_PARAMETERS} parâmetros.")


def sides_of(text: str) -> list[str]:
    sides = text.split("=")
    if len(sides) != 2:
        raise MathParseError("A equação precisa ter exatamente um sinal de igual.")
    return sides


@dataclass(frozen=True, slots=True)
class _Isolated:
    rhs: Any
    expression: str
    # A passagem, para a tela mostrar; `None` se a equação já foi escrita assim.
    latex: str | None


def _read_sides(equation: Differential) -> tuple[Node, Node]:
    dependent = equation.dependent
    left, right = (
        Parser(list(tokenize(side, dependent)), dependent).parse()
        for side in sides_of(equation.text)
    )
    return left, right


def _isolated(equation: Differential, left: Node, right: Node) -> _Isolated:
    """Isola a derivada: `L dI/dt + RI = E` vira `dI/dt = (E - RI)/L`."""
    rate = rate_name(equation.dependent)
    highest = f"{rate}2" if equation.order == 2 else rate
    is_written_so = left == Sym(highest) and not contains(right, highest)
    tree = right if is_written_so else _isolate(left, right, highest)
    if tree is not None:
        rhs, expression = to_sympy(tree), to_expression(tree)
        shown = to_latex(tree, {rate: equation.latex[1]})
    else:
        rhs = _solve(left, right, highest)
        rendered = _render(rhs)
        if rendered is None:
            raise MathParseError(CANNOT_ISOLATE)
        expression = rendered
        shown = sp.latex(rhs, ln_notation=True, symbol_names={_symbol(rate): equation.latex[1]})
        # O SymPy usa a letra teta para o degrau.
        shown = shown.replace(r"\theta\left(", r"\operatorname{degrau}\left(")
    return _Isolated(rhs, expression, None if is_written_so else f"{equation.latex[0]} = {shown}")


def _parse_differential(equation: Differential) -> ParsedEquation:
    dependent = equation.dependent
    left, right = _read_sides(equation)
    rate = rate_name(dependent)
    symbols = names_in([left, right])
    independent = _independent(equation.independent, dependent, symbols)
    names = [n for n in symbols if n not in (dependent, independent, rate, f"{rate}2")]
    _check_names(dependent, independent, names)
    isolated = _isolated(equation, left, right)

    size = sum(1 for side in (left, right) for _ in walk(side))
    is_first = equation.order == 1 and size <= CLOSED_FORM_MAX_NODES
    solution = closed_form(isolated.rhs, dependent, independent) if is_first else None
    return ParsedEquation(
        equation_type="ODE_2ND" if equation.order == 2 else "ODE_1ST",
        dependent_var=dependent,
        independent_var=independent,
        rhs_expression=isolated.expression,
        analytic_closed_form=solution,
        detected_parameters=_parameters(names),
        isolated_latex=isolated.latex,
    )


# Um sistema vem entre chaves, com uma equação por linha: \begin{cases} x'=y \\ y'=-x \end{cases}.
_SYSTEM = re.compile(r"\s*\$*\s*\\begin\{cases\}(.*)\\end\{cases\}\s*\$*\s*", re.DOTALL)
_LINE_BREAK = re.compile(r"\\\\(?:\[[^\]]*\])?")


def _parse_system(lines: Sequence[str]) -> ParsedEquation:
    """Duas equações de primeira ordem, sobre duas funções da mesma variável."""
    if len(lines) != 2:
        raise MathParseError("Um sistema tem duas equações, uma em cada linha.")
    found: list[Differential] = []
    for i, line in enumerate(lines, 1):
        if not line.strip():
            raise MathParseError(f"Falta escrever a equação {i} do sistema.")
        try:
            equation = mark_derivatives(checked_text(line))
        except ManyFunctionsError as error:
            raise MathParseError(
                f"Na equação {i} do sistema, deixe a derivada de uma função só."
            ) from error
        if equation is None or equation.order == 2:
            raise MathParseError(
                f"Na equação {i} do sistema, use uma primeira derivada, como x' ou dx/dt."
            )
        found.append(equation)
    first, second = found
    functions = (first.dependent, second.dependent)
    if functions[0] == functions[1]:
        raise MathParseError(f"As duas equações são sobre {functions[0]}: escreva uma por função.")
    variables = {equation.independent for equation in found} - {None}
    if len(variables) > 1:
        raise MathParseError("Derive as duas funções em relação à mesma variável.")
    independent = next(iter(variables), None) or "t"

    # x(t) é a própria x, também na equação da outra função.
    call = re.compile(rf"(\\[A-Za-z]+)|([{''.join(functions)}])\s*\(\s*{independent}\s*\)")
    isolated: list[_Isolated] = []
    symbols: list[str] = []
    for equation in found:
        plain = replace(equation, text=call.sub(lambda m: m[1] or f"{m[2]} ", equation.text))
        left, right = _read_sides(plain)
        symbols += names_in([left, right])
        isolated.append(_isolated(plain, left, right))
    rates = {rate_name(name) for name in functions}
    names = [n for n in dict.fromkeys(symbols) if n not in {*functions, independent, *rates}]
    for name in functions:
        _check_names(name, independent, names)
    shown = [one.latex or line.strip() for one, line in zip(isolated, lines, strict=True)]
    is_written_so = all(one.latex is None for one in isolated)
    return ParsedEquation(
        equation_type="SYSTEM",
        dependent_var=functions[0],
        independent_var=independent,
        rhs_expression=isolated[0].expression,
        analytic_closed_form=None,
        detected_parameters=_parameters(names),
        isolated_latex=None
        if is_written_so
        else rf"\begin{{cases}}{shown[0]}\\{shown[1]}\end{{cases}}",
        second=SecondEquation(functions[1], isolated[1].expression),
    )


def _parse_function(text: str) -> ParsedEquation:
    lhs, rhs = sides_of(text)
    dependent, written = _parse_function_name(lhs)
    tree = Parser(list(tokenize(rhs)), dependent).parse()
    symbols = names_in([tree])
    independent = _independent(written, dependent, symbols)
    names = [name for name in symbols if name not in (dependent, independent)]
    _check_names(dependent, independent, names)
    if dependent in symbols:
        raise MathParseError(f"Em uma função explícita, {dependent} não pode estar à direita.")
    to_sympy(tree)  # Recusa divisões por zero e potências grandes demais.
    return ParsedEquation(
        equation_type="EXPLICIT_FN",
        dependent_var=dependent,
        independent_var=independent,
        rhs_expression=to_expression(tree),
        analytic_closed_form=None,
        detected_parameters=_parameters(names),
    )


def checked_text(latex: str) -> str:
    """Texto normalizado, já com o tamanho conferido e sem as marcas de uso interno."""
    if len(latex) > MAX_LATEX_LENGTH:
        raise MathParseError(f"A equação passa do limite de {MAX_LATEX_LENGTH} caracteres.")
    if any(mark in latex for mark in (_FIRST, _SECOND, DIFFERENTIAL, OPERATOR)):
        raise MathParseError("Caractere não permitido.")
    text = normalize(latex)
    if not text:
        raise MathParseError("Informe uma equação.")
    return text


def parse_equation(latex: str) -> ParsedEquation:
    if len(latex) <= MAX_LATEX_LENGTH and (system := _SYSTEM.fullmatch(latex)):
        return _parse_system(_LINE_BREAK.split(system[1]))
    text = checked_text(latex)
    equation = mark_derivatives(text)
    return _parse_function(text) if equation is None else _parse_differential(equation)
