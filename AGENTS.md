# AGENTS.md — Verhulst Lab

## 1. Missão do Sistema
Verhulst Lab é um ambiente colaborativo para estudar equações diferenciais a partir da resolução de problemas, para professores e estudantes. Há percursos guiados da equação logística, do decaimento e de massa e mola; os demais recursos valem para equações de primeira e segunda ordem, sistemas de duas equações, calor em uma barra e corda vibrante.
Fluxos críticos:
1. Professor abre uma rodada com problemas e prazo; os alunos resolvem em sigilo, tiram dúvidas em particular e, depois do prazo, apresentam as soluções à turma.
2. Professor cria turma, publica exercícios (texto, PDF ou foto) e acompanha envios.
3. Professor e alunos resolvem exercícios no Estúdio com gráfico em tempo real (analítico, Euler, RK4, linha de fase e campo de direções) e exportam soluções em PDF ou PNG para o mural do grupo.
4. Ao abrir qualquer PDF ou foto na plataforma, o botão "Recortar equação" permite selecionar a região da fórmula na página, executar OCR -> LaTeX editável -> parsing simbólico -> gráfico interativo, e salvar o gráfico ancorado às coordenadas normalizadas [0, 1] da página.
5. O aluno transforma o que resolveu em um trabalho no caderno de pesquisa, com referências, e exporta em PDF ou LaTeX.

## 2. Leitura Obrigatória Antes de Alterar Código
- Leia `docs/harness/PROGRESS.md` antes de iniciar qualquer tarefa.
- Leia o arquivo correspondente em `docs/knowledge/` antes de tocar em matemática (`01`), backend/DB (`02`), frontend/recorte (`03`) ou aulas (`04`).
- Consulte a skill aplicável em `.agent/skills/` antes de implementar um módulo novo.

## 3. Invariantes Inegociáveis (Hard Rules)
1. **ZERO `eval()` / `exec()` / `new Function()`:** Expressões matemáticas no backend devem passar pelo leitor próprio (`backend/app/services/math_parser.py`), com whitelist explícita de funções e limites de tamanho/profundidade de AST. `sympify`, `parse_expr` e `sympy.parsing` também são proibidos, porque usam `eval`. No frontend, use exclusivamente o avaliador de AST seguro em `frontend/src/engine/evaluator.ts` (ou `mathjs` compilado com escopo fechado sem acesso a propriedades).
2. **Integradores numéricos rodam no cliente (TypeScript):** Euler, RK4, linha de fase e avaliação explícita rodam no navegador a 60 fps ao mover sliders. O backend não calcula pontos frame-a-frame.
3. **Coordenadas de recorte sempre normalizadas:** `crop_rect` persiste `{ x, y, w, h }` no intervalo fechado `[0.0, 1.0]` relativo às dimensões da página/imagem original. Nunca salve pixels absolutos de viewport.
4. **OCR sempre editável antes/junto ao gráfico:** O resultado de `/api/v1/ocr/equation` é preenchido em um campo `MathLive`/LaTeX editável acoplado ao gráfico para correção em 1 clique.
5. **OCR plugável e testável offline:** Toda chamada de OCR passa pela interface `EquationOCRProvider`. Testes automatizados e ambiente sem API key usam `OCR_PROVIDER=mock` ou `local_onnx`; produção/dev conectado usa `gemini` (ou outro provider configurado).
6. **Autorização estrita por turma:** Apenas `PROFESSOR` dono da turma cria/edita exercícios e gerencia convites. Apenas membros da turma leem anexos, recortam e salvam gráficos daquela turma.
7. **UI científica autoral:** Siga rigorosamente `docs/knowledge/03-frontend-ui-and-crop.md`. Proibido gradiente roxo/azul decorativo, hero centralizado genérico ou empilhamento simétrico de cards sem função.

## 4. Protocolo de Execução e Verificação (Loop Obrigatório)
Para cada subtarefa:
1. Planeje os arquivos afetados e atualize `docs/harness/PROGRESS.md` para `IN_PROGRESS`.
2. Implemente o menor incremento funcional testável (vertical slice).
3. Escreva ou atualize testes unitários/integração correspondentes.
4. Execute `python scripts/verify_harness.py` (ou o subconjunto da fase).
5. Só marque `DONE` em `docs/harness/PROGRESS.md` quando todos os checks passarem sem warnings críticos.
6. Registre qualquer mudança arquitetural relevante em `docs/harness/PROGRESS.md` (seção "Decisões e Desvios").
