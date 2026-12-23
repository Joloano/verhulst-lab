---
name: ode-math-engine
description: Use ao alterar o parser simbólico, o avaliador TS, os integradores, a linha de fase ou o campo de direções.
---
# Motor de EDOs
Leia antes: `docs/knowledge/01-math-and-numerical.md`.

1. Escreva primeiro o golden test com valor conhecido (analítico, sempre que existir).
2. Backend: tokenizar, montar AST própria com whitelist e só então construir objetos SymPy. Nunca passe texto do usuário a `sympify` ou `parse_expr`, pois ambos usam `eval`.
3. Cliente: compile `rhs_expression` uma vez por equação; ao mover um slider, só reavalie com outro escopo.
4. Integradores são funções puras. `NaN`, `Infinity` ou `|y| > 1e9` encerram com status `DIVERGED` e preservam os pontos já calculados.
5. Toda função aceita no backend precisa existir no avaliador TS, e vice-versa.

Pronto quando: golden tests passam nos dois lados e payloads maliciosos retornam 422.
