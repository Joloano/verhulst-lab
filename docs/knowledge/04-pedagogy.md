# Knowledge 04 — Aulas guiadas

## 1. Abordagem
Ensino através da resolução de problemas: o problema vem antes da teoria, e a formalização fecha a aula. Todo o percurso usa a mesma situação, um lago com 10 mil peixes.

Cada aula segue a ordem: situação, previsão ou tentativa, retorno, construção e síntese.

## 2. Regras do conteúdo (`frontend/src/learn/content.ts`)
- Não apresente uma fórmula que o aluno possa construir.
- Toda alternativa tem retorno próprio, que responde à ideia por trás do erro e não entrega a resposta.
- Dicas são graduais. Depois de duas tentativas, a explicação pode ser aberta: ninguém fica preso.
- Previsões e respostas abertas não têm certo ou errado.
- Toda afirmação numérica tem um teste em `content.test.ts`, calculado pelo motor do sistema.

## 3. Conferência (`check.ts`)
- Números aceitam vírgula, ponto e fração simples.
- Equações são comparadas pelo comportamento em vários pontos, então qualquer forma equivalente vale.
- Sem um erro previsto, o retorno mostra um caso concreto em que a equação do aluno falha.

## 4. Professor
- As aulas têm roteiro: objetivo, tempo, perguntas para a discussão e o erro a observar.
- `released_lessons` define até qual aula a turma chega; o servidor recusa respostas de aulas fechadas.
- O painel oculta nomes por padrão. "Vale discutir" aparece quando metade ou mais de quem tentou não acertou de primeira.
- As respostas do professor não são registradas.

## 5. Limites
A correção roda no navegador porque as atividades são formativas. Não use o painel para atribuir nota.
