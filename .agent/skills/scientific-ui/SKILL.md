---
name: scientific-ui
description: Use ao criar ou alterar telas, componentes, gráficos ou exportações visuais.
---
# Interface científica
Leia antes: `docs/knowledge/03-frontend-ui-and-crop.md`.

1. Use os tokens de `frontend/src/styles/tokens.css`; nenhum hexadecimal solto em componentes.
2. Alinhe à esquerda, separe com bordas de 1px e evite cards decorativos, gradientes, sombras difusas e emojis.
3. Números, erros, coordenadas e códigos usam a classe `num` (monoespaçada, `tabular-nums`).
4. Cada tela trata `loading`, `empty`, `error` e `focus-visible`.
5. Cor nunca é o único sinal: a curva analítica é tracejada e os equilíbrios têm rótulo.
6. Sliders não disparam requisições; o recálculo é local.
7. O quadro é só fundo: texto fica sempre em folha branca ou superfície opaca. Botões usam `Button`, com uma ação `primary` por área.
8. Confira as heurísticas da seção "Usabilidade" do Knowledge 03.

Pronto quando: a tela funciona só com teclado e em largura de celular.
