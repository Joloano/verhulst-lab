# Knowledge 04 — Aulas guiadas

## 1. Abordagem
Ensino através da resolução de problemas: o problema vem antes da teoria, e a formalização fecha a aula.

Cada aula segue a ordem: situação, previsão ou tentativa, retorno, construção e síntese.

As aulas formam **percursos** (`frontend/src/learn/paths/`), cada um em torno de uma situação:

| Percurso | Situação | Teoria |
| --- | --- | --- |
| `logistica`, 8 aulas | Um lago com 10 mil peixes | Modelo exponencial e logístico, análise qualitativa, Euler |
| `decaimento`, 3 aulas | O césio de Goiânia; o carvão de um sambaqui | Equação separável, meia-vida, datação |
| `massa-mola`, 3 aulas | O aparelho que mede a massa na Estação Espacial; a roda de um carro | Segunda ordem, período, equação característica |

Um percurso novo é um `LessonPath`: aulas, convite ao aluno, visão geral ao professor e o espaço da previsão (`prediction`: eixos, formas prontas e curva do modelo). O identificador entra também em `PathId`, em `api/lessons.ts`, e em `LessonPath`, em `db/models.py`; um teste confere que as duas listas são iguais. Ele não muda depois: é por ele que as respostas são guardadas.

## 2. Regras do conteúdo (`frontend/src/learn/paths/`)
- Não apresente uma fórmula que o aluno possa construir.
- Toda alternativa tem retorno próprio, que responde à ideia por trás do erro e não entrega a resposta.
- Dicas são graduais. Depois de duas tentativas, a explicação pode ser aberta: ninguém fica preso.
- Previsões e respostas abertas não têm certo ou errado.
- Toda afirmação numérica tem um teste em `paths/paths.test.ts`, calculado pelo motor do sistema.
- Fato histórico ou físico precisa de fonte, no comentário da constante. Sem fonte firme, a situação é apresentada como suposição.
- A previsão desenhada na primeira aula volta em outra, ao lado do modelo: `comparedIn` diz em qual.
- Metas de experimento, roteiro do professor e textos de exemplo saem sem formatação: neles, nada de `$` nem de negrito.

## 3. Conferência (`check.ts`)
- Números aceitam vírgula, ponto e fração simples.
- Equações são comparadas pelo comportamento em vários pontos (`probes`), então qualquer forma equivalente vale. Em segunda ordem, também com velocidades diferentes de zero: sem isso, um erro no amortecimento passaria.
- Sem um erro previsto, o retorno mostra um caso concreto em que a equação do aluno falha.

Os experimentos têm as contas em `experiments.ts` e a tela em `ExperimentActivity.tsx`. Depois de resolvidos, continuam disponíveis para comparar.

## 4. Professor
- As aulas têm roteiro: objetivo, tempo, perguntas para a discussão e o erro a observar.
- `released_lessons` guarda, para cada percurso, até qual aula a turma chega; o servidor recusa respostas de aulas fechadas. Turma nova começa com a primeira aula da equação logística aberta.
- O painel mostra um percurso por vez. O jogo de dados reúne os lançamentos de todos, com a média da turma.
- O painel oculta nomes por padrão. "Vale discutir" aparece quando metade ou mais de quem tentou não acertou de primeira.
- As respostas do professor não são registradas.

## 5. Limites
A correção roda no navegador porque as atividades são formativas. Não use o painel para atribuir nota.
