r"""Parser seguro de LaTeX para EDOs de 1ª ordem e funções explícitas.

O texto do usuário nunca chega a `sympify`/`parse_expr`, que usam `eval`. Ele é tokenizado,
vira uma AST própria restrita à whitelist e só então são construídos objetos SymPy.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Any, Literal

import sympy as sp

MAX_LATEX_LENGTH = 500
MAX_DEPTH = 40
MAX_NODES = 200
MAX_PARAMETERS = 12
MAX_CONSTANT_EXPONENT = 64
MAX_CONSTANT = sp.Integer(10) ** 100
CLOSED_FORM_MAX_NODES = 60

FUNCTIONS = frozenset({"sin", "cos", "tan", "exp", "ln", "log", "sqrt", "abs"})
# Como se escreve no Brasil. A partir da AST, cada função tem um nome só.
ALIASES = {"sen": "sin", "tg": "tan"}
# Soltos entre outras letras, estes nomes indicam uma função, e não um produto como s·e·n·u.
_NAMES_IN_WORDS = re.compile(
    "arcsen|arcsin|arccos|arctan|arctg|cossec|senh|sinh|cosh|tanh|cotg|tgh|sqrt|"
    "sen|sin|cos|tan|exp|log|sec|csc|cot|tg|ln"
)
GREEK = frozenset(
    "alpha beta gamma delta epsilon varepsilon zeta eta theta kappa lambda mu nu xi rho sigma "
    "tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Phi Psi Omega".split()
)

EquationType = Literal["ODE_1ST", "ODE_2ND", "EXPLICIT_FN"]


class MathParseError(ValueError):
    """Entrada inválida; a mensagem pode ser mostrada ao usuário."""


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
class ParsedEquation:
    equation_type: EquationType
    dependent_var: str
    independent_var: str
    rhs_expression: str
    analytic_closed_form: str | None
    detected_parameters: list[Parameter]


# --------------------------------------------------------------------------- normalização


def _initial_value(match: re.Match[str]) -> str:
    return match[1] or f"{match[2]}_0"


_REPLACEMENTS: list[tuple[re.Pattern[str], str | Callable[[re.Match[str]], str]]] = [
    (re.compile(r"\\(?:mleft|mright|left|right|displaystyle|bigl|bigr|big|Big)(?![A-Za-z])"), ""),
    (re.compile(r"\\(?:quad|qquad)(?![A-Za-z])|\\[,;:! ]|~|&"), " "),
    (re.compile(r"\\(?:dfrac|tfrac)(?![A-Za-z])"), r"\\frac"),
    (re.compile(r"\\(?:mathrm|operatorname|text|mathit)\s*\{\s*([A-Za-z]+)\s*\}"), r"\\op{\1}"),
    (re.compile(r"\\operatorname\s*\{\s*(\\op\{[A-Za-z]+\})\s*\}"), r"\1"),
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
]


def _normalize(latex: str) -> str:
    text = latex.strip().strip("$").strip()
    for pattern, replacement in _REPLACEMENTS:
        text = pattern.sub(replacement, text)
    return text.strip()


_VAR = r"([A-Za-z])"
_ARG = r"(?:\(([A-Za-z])\))?"
_LHS_ODE = [
    # dP/dt em fração, com a função no numerador ou depois do operador
    (re.compile(rf"\\frac\{{d{_VAR}{_ARG}\}}\{{d{_VAR}\}}"), (1, 3)),
    (re.compile(rf"\\frac\{{d\}}\{{d{_VAR}\}}{_VAR}{_ARG}"), (2, 1)),
    (re.compile(rf"d{_VAR}{_ARG}/d{_VAR}"), (1, 3)),
    (re.compile(rf"{_VAR}'{_ARG}"), (1, 2)),
    (re.compile(rf"\\dot\{{?{_VAR}\}}?{_ARG}"), (1, 2)),
]
_LHS_EXPLICIT = re.compile(rf"{_VAR}{_ARG}")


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


def _parse_lhs(lhs: str) -> tuple[EquationType, str, str | None]:
    compact = _without_outer_braces(re.sub(r"\s+", "", lhs))
    for pattern, (dep_group, indep_group) in _LHS_ODE:
        if match := pattern.fullmatch(compact):
            return "ODE_1ST", match.group(dep_group), match.group(indep_group)
    if match := _LHS_EXPLICIT.fullmatch(compact):
        return "EXPLICIT_FN", match.group(1), match.group(2)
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
    kind: Literal["num", "sym", "fn", "const", "op", "frac"]
    value: str


# Derivadas de uma equação de segunda ordem, trocadas por um caractere antes da leitura. São de
# uso privado do Unicode: o texto do usuário não pode contê-las.
_SECOND, _FIRST = "\ue002", "\ue001"
_TWO = r"\^\s*(?:\{\s*2\s*\}|2)\s*"
_LETTER = r"([A-Za-z])\s*"
_AT = r"(?:\(\s*([A-Za-z])\s*\))?"
_SECOND_FORMS = [
    re.compile(rf"\\frac\s*\{{\s*d\s*{_TWO}{_LETTER}\}}\s*\{{\s*d\s*{_LETTER}{_TWO}\}}"),
    re.compile(rf"{_LETTER}'\s*'\s*{_AT}"),
    re.compile(rf"\\ddot\s*\{{?\s*{_LETTER}\}}?\s*{_AT}"),
]


def rate_name(dependent: str) -> str:
    """Nome da primeira derivada nas expressões devolvidas ao cliente."""
    return f"{dependent}_dot"


def _mark_derivatives(text: str) -> tuple[str, str, str | None] | None:
    """Troca as derivadas por marcas e devolve também as variáveis; `None` se não há segunda."""
    found = next((m for form in _SECOND_FORMS if (m := form.search(text))), None)
    if found is None:
        return None
    dependent, independent = found[1], found[2]
    for form in _SECOND_FORMS:
        for match in form.finditer(text):
            if match[1] != dependent:
                raise MathParseError("Use uma única função incógnita na equação.")
            independent = independent or match[2]
        text = form.sub(f" {_SECOND} ", text)
    y = re.escape(dependent)
    first = [
        rf"\\frac\s*\{{\s*d\s*{y}\s*\}}\s*\{{\s*d\s*{_LETTER}\}}",
        rf"{y}\s*'\s*{_AT}",
        rf"\\dot\s*\{{?\s*{y}\s*\}}?\s*{_AT}",
    ]
    for pattern in first:
        text = re.sub(pattern, f" {_FIRST} ", text)
    return text, dependent, independent


def _tokenize(text: str, dependent: str = "") -> Iterator[Token]:
    position = 0
    text = text.rstrip()
    while position < len(text):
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


class _Parser:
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
        while self._starts_factor() and (token := self._peek()) and token.kind != "fn":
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


def _walk(node: Node) -> Iterator[Node]:
    yield node
    match node:
        case Neg(arg=arg) | Call(arg=arg):
            yield from _walk(arg)
        case Bin(left=left, right=right):
            yield from _walk(left)
            yield from _walk(right)


_SYMPY_FUNCTIONS: dict[str, Any] = {
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "exp": sp.exp,
    "ln": sp.log,
    "log": lambda x: sp.log(x) / sp.log(10),
    "sqrt": sp.sqrt,
    "abs": sp.Abs,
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
                exponent = f"{_wrapped(exponent)} * {independent}"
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


def _parse_second_order(text: str, dependent: str, explicit: str | None) -> ParsedEquation:
    """Isola a segunda derivada: `mx'' + bx' + kx = F` vira `x'' = (F - bx' - kx)/m`."""
    sides = text.split("=")
    if len(sides) != 2:
        raise MathParseError("A equação precisa ter exatamente um sinal de igual.")
    trees = [_Parser(list(_tokenize(side, dependent)), dependent).parse() for side in sides]
    rate = rate_name(dependent)
    symbols = list(
        dict.fromkeys(n.name for tree in trees for n in _walk(tree) if isinstance(n, Sym))
    )
    independent = _independent(explicit, dependent, symbols)
    if dependent == independent or "e" in (dependent, independent):
        raise MathParseError("Escolha letras diferentes para as variáveis, exceto 'e'.")
    names = [n for n in symbols if n not in (dependent, independent, rate, f"{rate}2")]
    if len(names) > MAX_PARAMETERS:
        raise MathParseError(f"A equação tem mais de {MAX_PARAMETERS} parâmetros.")

    if trees[0] == Sym(f"{rate}2") and not any(
        isinstance(n, Sym) and n.name == f"{rate}2" for n in _walk(trees[1])
    ):
        expression: str | None = to_expression(trees[1])
    else:
        second = _symbol(f"{rate}2")
        difference = sp.expand(to_sympy(trees[0]) - to_sympy(trees[1]))
        slope = difference.coeff(second, 1)
        rest = difference.subs(second, 0)
        if slope == 0 or sp.expand(difference - slope * second - rest) != 0 or slope.has(second):
            raise MathParseError("Não foi possível isolar a segunda derivada.")
        expression = _render(sp.expand(-rest / slope))
    if expression is None:
        raise MathParseError("Não foi possível isolar a segunda derivada.")
    return ParsedEquation(
        equation_type="ODE_2ND",
        dependent_var=dependent,
        independent_var=independent,
        rhs_expression=expression,
        analytic_closed_form=None,
        detected_parameters=_parameters(names),
    )


def parse_equation(latex: str) -> ParsedEquation:
    if len(latex) > MAX_LATEX_LENGTH:
        raise MathParseError(f"A equação passa do limite de {MAX_LATEX_LENGTH} caracteres.")
    if _FIRST in latex or _SECOND in latex:
        raise MathParseError("Caractere não permitido.")
    text = _normalize(latex)
    if not text:
        raise MathParseError("Informe uma equação.")
    if (marked := _mark_derivatives(text)) is not None:
        return _parse_second_order(*marked)
    sides = text.split("=")
    if len(sides) != 2:
        raise MathParseError("A equação precisa ter exatamente um sinal de igual.")

    equation_type, dependent, explicit_independent = _parse_lhs(sides[0])
    tree = _Parser(list(_tokenize(sides[1])), dependent).parse()

    symbols = list(dict.fromkeys(n.name for n in _walk(tree) if isinstance(n, Sym)))
    independent = _independent(explicit_independent, dependent, symbols)
    if dependent == independent or "e" in (dependent, independent):
        raise MathParseError("Escolha letras diferentes para as variáveis, exceto 'e'.")
    if equation_type == "EXPLICIT_FN" and dependent in symbols:
        raise MathParseError(f"Em uma função explícita, {dependent} não pode estar à direita.")

    names = [name for name in symbols if name not in (dependent, independent)]
    if len(names) > MAX_PARAMETERS:
        raise MathParseError(f"A equação tem mais de {MAX_PARAMETERS} parâmetros.")

    rhs = to_sympy(tree)
    solution = None
    if equation_type == "ODE_1ST" and sum(1 for _ in _walk(tree)) <= CLOSED_FORM_MAX_NODES:
        solution = closed_form(rhs, dependent, independent)

    return ParsedEquation(
        equation_type=equation_type,
        dependent_var=dependent,
        independent_var=independent,
        rhs_expression=to_expression(tree),
        analytic_closed_form=solution,
        detected_parameters=_parameters(names),
    )
