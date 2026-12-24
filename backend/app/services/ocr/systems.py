r"""Um sistema de equações lido de uma imagem.

Cada leitor escreve de um jeito: com `\left\{\begin{array}{l}` ou `aligned`, com chaves em volta de
cada linha e, às vezes, sem o começo do ambiente. A plataforma guarda todos como `\begin{cases}`.
"""

import re

_NAMES = r"(?:array|aligned|align\*?|gathered|split|cases|matrix)"
_BLOCK = re.compile(
    r"(?:\\left\s*)?(?:\\\{|\\lbrace)?\s*"
    rf"(?:\\begin\{{{_NAMES}\}}\s*(?:\{{[lcr|\s]*\}})?)?"
    rf"(?P<rows>.*?)\\end\{{{_NAMES}\}}\s*(?:\\right\s*\.)?",
    re.DOTALL,
)
_ROW_BREAK = re.compile(r"\\\\\s*(?:\[[^\]]*\])?")


def _closing(row: str) -> int:
    """Onde fecha a chave que abre a linha; -1 se ela não fecha."""
    depth = 0
    for i, char in enumerate(row):
        if char in "{}" and row[i - 1 : i] != "\\":
            depth += 1 if char == "{" else -1
            if depth == 0:
                return i
    return -1


def _tidy_row(row: str) -> str:
    row = row.replace(r"\&", " ").replace("&", " ").strip().rstrip(",;.").strip()
    missing = row.count("{") - row.count("}")
    # Uma chave sem par nas pontas é do ambiente que o leitor cortou.
    while missing > 0 and row.startswith("{"):
        row, missing = row[1:].strip(), missing - 1
    while missing < 0 and row.endswith("}"):
        row, missing = row[:-1].strip(), missing + 1
    while row.startswith("{") and _closing(row) == len(row) - 1:
        row = row[1:-1].strip()
    return row


def as_system(latex: str) -> str:
    """O mesmo LaTeX, com as linhas de um sistema em `cases`. Uma equação só fica como está."""
    match = _BLOCK.fullmatch(latex.strip())
    if match is None:
        return latex
    rows = [row for row in map(_tidy_row, _ROW_BREAK.split(match["rows"])) if row]
    if len(rows) < 2:
        return rows[0] if rows else latex
    lines = r"\\".join(rows)
    return rf"\begin{{cases}}{lines}\end{{cases}}"
