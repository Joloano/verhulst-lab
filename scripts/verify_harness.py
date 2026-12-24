#!/usr/bin/env python3
"""Gate determinístico do Verhulst Lab. Execute ao final de cada fase.

Com `--e2e`, roda também a suíte Playwright, que precisa de um navegador instalado.
"""

from __future__ import annotations

import ast
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORBIDDEN_PATTERNS = [
    (re.compile(r"\beval\s*\("), "Uso proibido de eval()"),
    # O lookbehind libera o método RegExp.prototype.exec (`re.exec(...)`) do TypeScript.
    (re.compile(r"(?<![.\w])exec\s*\("), "Uso proibido de exec()"),
    (re.compile(r"new\s+Function\s*\("), "Uso proibido de new Function()"),
]
# O SymPy lê texto com `eval`.
SYMPY_READERS = {"sympify", "parse_expr", "parsing"}


def run(cmd: list[str], cwd: Path) -> bool:
    print(
        f"\n>>> [{' '.join(cmd)}] (cwd={cwd.relative_to(ROOT) if cwd != ROOT else '.'})", flush=True
    )
    result = subprocess.run(cmd, cwd=cwd)
    return result.returncode == 0


def is_test_file(file: Path) -> bool:
    relative = file.relative_to(ROOT)
    return "tests" in relative.parts or ".test." in file.name


def sympy_readers(source: str) -> set[str]:
    """Leitores de texto do SymPy usados em um código Python. Os comentários podem citá-los."""
    names: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        match node:
            case ast.Name(id=name) | ast.Attribute(attr=name):
                names.add(name)
            case ast.Import(names=modules):
                names.update(part for module in modules for part in module.name.split("."))
            case ast.ImportFrom(module=module, names=members):
                names.update((module or "").split("."), (member.name for member in members))
            case ast.Call(func=ast.Name(id="S") | ast.Attribute(attr="S")):
                names.add("sympify")  # S(texto) é outro nome dele.
    return names & SYMPY_READERS


def check_security_invariants() -> bool:
    print("\n>>> [Static Security Gate] Verificando proibição de avaliar texto como código")
    ok = True
    for base in (ROOT / "backend" / "app", ROOT / "frontend" / "src"):
        for file in base.rglob("*"):
            if file.suffix not in {".py", ".ts", ".tsx"} or is_test_file(file):
                continue
            text = file.read_text(encoding="utf-8", errors="ignore")
            reasons = [reason for pattern, reason in FORBIDDEN_PATTERNS if pattern.search(text)]
            if file.suffix == ".py":
                readers = sorted(sympy_readers(text))
                reasons += [f"Uso proibido de {name}, do SymPy, que usa eval()" for name in readers]
            for reason in reasons:
                print(f"FAIL: {reason} em {file.relative_to(ROOT)}")
                ok = False
    return ok


def check_project_layout() -> bool:
    """Um módulo ausente reprova o gate, em vez de ser ignorado em silêncio."""
    ok = True
    for manifest in (ROOT / "backend" / "pyproject.toml", ROOT / "frontend" / "package.json"):
        if not manifest.exists():
            print(f"FAIL: {manifest.relative_to(ROOT)} não encontrado")
            ok = False
    return ok


def main() -> int:
    if not check_project_layout():
        print("\n=== HARNESS RESULT: FAIL ===")
        return 1

    ok = check_security_invariants()

    backend = ROOT / "backend"
    ok &= run([sys.executable, "-m", "ruff", "check", "app", "tests"], backend)
    ok &= run([sys.executable, "-m", "mypy", "app/services"], backend)
    ok &= run([sys.executable, "-m", "pytest", "-q"], backend)

    frontend = ROOT / "frontend"
    npm_cmd = "npm.cmd" if sys.platform == "win32" else "npm"
    ok &= run([npm_cmd, "run", "typecheck"], frontend)
    ok &= run([npm_cmd, "run", "test", "--", "--run"], frontend)
    ok &= run([npm_cmd, "run", "build"], frontend)

    if "--e2e" in sys.argv[1:]:
        # O Playwright sobe a API com este mesmo interpretador.
        os.environ["PYTHON"] = sys.executable
        ok &= run([npm_cmd, "run", "e2e"], frontend)

    print("\n=== HARNESS RESULT:", "PASS ===" if ok else "FAIL ===")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
