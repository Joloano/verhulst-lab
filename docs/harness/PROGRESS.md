# PROGRESS — Verhulst Lab

Status possíveis: `TODO | IN_PROGRESS | DONE`. Uma fase só começa quando o gate da anterior passa por inteiro.

| Fase | Escopo | Status |
| --- | --- | --- |
| 0 | Harness e infraestrutura base | DONE |
| 1 | Núcleo matemático (parser SymPy + engine TS) | DONE |
| 2 | Estúdio de resolução e exportação PDF/PNG | DONE |
| 3 | Autenticação, turmas, exercícios e mural | DONE |
| 4 | Recortar equação -> gráfico salvável | DONE |
| 5 | Biblioteca de gráficos e polimento de UX | DONE |
| 6 | E2E Playwright e documentação operacional | DONE |
| 7 | Cadastro com SIAPE e matrícula; gestão de alunos pelo professor | DONE |
| 8 | Aulas guiadas por resolução de problemas e acompanhamento do professor | DONE |
| 9 | Segurança, implantação e publicação | DONE |
| 10 | Pendências registradas como issues (11 a 20) | IN_PROGRESS |
| 11 | Alinhamento ao projeto de pesquisa: rodadas, problemas, 2ª ordem, calor e onda, caderno | DONE |
| 12 | Defeitos graves: segurança e issues 38 a 44, 65 e 66 | DONE |
| 13 | Demais defeitos: issues 45 a 48 e 69 | DONE |
| 14 | Uso em produção: issues 58 a 60 | DONE |
| 15 | Melhorias: issues 49 a 57, 61, 62, 64, 67 e 68 | DONE |

## Critérios de aceite

Todas as fases exigem `python scripts/verify_harness.py` com `PASS`.

### Fase 0
- `AGENTS.md`, `docs/knowledge/*`, `.agent/skills/*`, `PROGRESS.md`, `verify_harness.py`, `docker-compose.yml`, `.env.example`.
- `backend/`: FastAPI, `/health`, Alembic, pytest. `frontend/`: Vite, React, TS strict, Tailwind, Vitest, tokens CSS.

### Fase 1
- `math_parser.py` e `POST /api/v1/math/parse`; 422 para entrada inválida ou maliciosa; guarda de complexidade e tempo.
- Engine: `evaluator.ts`, `integrators.ts`, `phase.ts`, `directionField.ts`.
- Golden tests: RK4 com erro < 1e-4, erro de Euler maior que o de RK4, inflexão em P = 50 com dP/dt = 12.5, instabilidade de Euler com dt = 4.5, equilíbrios e payloads maliciosos.

### Fase 2
- Split-pane 42/58; MathLive ligado ao `/math/parse`; presets Clássica, Colheita, Sazonal e Gompertz.
- Sliders dinâmicos + `P0`, `dt`, `t_max`; três vistas; painel de diagnóstico; exportação PDF e PNG 2x.
- Testes de componentes em Vitest.

### Fase 3
- Migrações de todas as tabelas; JWT + RBAC; turmas por `invite_code`; exercícios com anexo; submissões; feed; comentários.
- Upload: magic bytes (PDF/PNG/JPEG/WebP), limite de 15 MB configurável, nome UUID no storage.
- `backend/scripts/seed_demo.py`: 1 professor, 2 alunos, 1 turma, 3 exercícios, um deles com PDF gerado.
- Testes: fluxo completo; aluno não cria exercício; não membro recebe 403.

### Fase 4
- Providers `gemini`, `local_onnx` e `mock`; `POST /ocr/equation`; criação de gráficos e listagem por anexo.
- `DocumentViewer`: páginas, zoom, atalho `S`, recorte >= 2x no PDF e resolução original na foto, drawer e pinos clicáveis.
- Testes de OCR, persistência de `crop_rect`, seletor de recorte e drawer.

### Fase 5
- Publicar no Mural a partir do Estúdio; biblioteca com filtros por exercício, autor e origem; abrir no Estúdio.
- Responsividade, estados de erro e vazio, teclado (`Tab`, `Esc`, `S`), auditoria contra o Knowledge 03.

### Fase 6
- `frontend/e2e/core-flow.spec.ts` com três fluxos: professor publica exercício com PDF; aluno recorta, salva e revê o pino após recarregar; aluno envia solução e professor a vê no mural.
- `README.md` com Docker Compose, seed, troca de `OCR_PROVIDER` e harness.

### Fase 7
- Login por SIAPE, matrícula ou e-mail; cadastro com formulário próprio de cada perfil.
- Professor cria, lista, edita, redefine senha e remove os alunos das próprias turmas.
- Cada pessoa edita e exclui a própria conta. Testes de tomada de conta e de sessão revogada.

### Fase 8
- Oito aulas com previsão, retorno por erro, dicas e síntese; matemática conferida por testes.
- Professor libera aulas, vê erros comuns e previsões e envia devolutivas.

### Fase 9
- Sessão revogável em cookie HttpOnly, código de cadastro, limites, CSP e remoção de metadados, com testes.
- Imagens de produção verificadas em execução; CI, CodeQL e Dependabot.

### Fase 10
- Os critérios de aceite estão em cada issue do repositório.

### Fase 11
- Rodadas com prazo, sigilo e apresentação, como na metodologia de resolução de problemas do projeto.
- Problemas prontos na ordem da teoria; Estúdio com segunda ordem; calor em barra e corda vibrante.
- Caderno de pesquisa com referências, exportável.

### Fases 12 a 15
- Os critérios de aceite estão nas issues. Cada correção vai em um PR próprio, com teste que falha sem ela.

## Decisões e Desvios

| Data | Decisão | Motivo |
| --- | --- | --- |
| 2026-12-23 | O gate reprova se `backend/` ou `frontend/` não existir | O script original dava PASS com o projeto vazio |
| 2026-12-23 | O gate permite `.exec(` como método e ignora arquivos `*.test.*` | `RegExp.exec` é legítimo; os testes precisam conter payloads maliciosos |
| 2026-12-23 | `mypy` em modo strict via `pyproject.toml` | O Knowledge 02 exige `--strict`, e o comando do gate não o passava |
| 2026-12-23 | PostgreSQL do Compose exposto na porta 5433 do host | A 5432 já está ocupada na máquina de desenvolvimento |
| 2026-12-23 | Parser LaTeX próprio (tokenização + AST) em vez de `sympy.parsing.latex`/`parse_expr` | `parse_expr` usa `eval`; a AST própria mantém a whitelist e dispensa dependências extras |
| 2026-12-23 | `log` é a base 10 e `ln` o logaritmo natural, no backend e no cliente | Convenção usual em materiais brasileiros |
| 2026-12-23 | Forma fechada também para Gompertz; o valor inicial é o símbolo `<dep>0` (ex.: `P0`) | Permite comparar erros nos dois modelos |
| 2026-12-23 | Fórmulas do PDF convertidas em vetores a partir do SVG do MathJax | O `@react-pdf/renderer` não renderiza LaTeX |
| 2026-12-23 | Alerta leve do npm no KaTeX (via `remark-math`) aceito | Só o parser é usado; a renderização afetada não é chamada |
| 2026-12-23 | Testes usam PostgreSQL 16 embutido (`pgserver`) ou `TEST_DATABASE_URL` | O gate roda sem Docker |
| 2026-12-23 | Adicionados `POST /auth/refresh`, `POST /classrooms/{id}/invite-code`, `GET/PATCH /exercises/{id}` e `GET /submissions/{id}/comments` | Necessários para renovar sessão, gerenciar convites, editar exercícios e ler comentários |
| 2026-12-23 | Exercícios e envios usam só `multipart/form-data` | Um único formato cobre os casos com e sem anexo |
| 2026-12-23 | Envio `PRIVATE` visível só ao autor e ao professor, inclusive anexos, comentários e gráficos ancorados | Pertencer à turma não basta |
| 2026-12-23 | `crop_rect` também exige `x + w <= 1` e `y + h <= 1` no cliente, na API e no banco | Sem isso, um recorte poderia sair da página |
| 2026-12-23 | `OCR_PROVIDER=gemini` é o valor canônico (o `AGENTS.md` cita `gemini_vision`) | Segue o Knowledge 02 e o prompt mestre |
| 2026-12-23 | `mock` avisa na tela que a leitura é simulada e é recusado com `ENV=prod` | Evita um mock escondido em produção |
| 2026-12-23 | Adicionado o modelo de capacidade sazonal; a taxa sazonal ficou com a descrição corrigida e solução exata | Só a sazonalidade em K produz oscilação em torno de K; o Knowledge 01 foi corrigido |
| 2026-12-23 | Forma fechada aceita taxa variável r(t) (seno, cosseno, exponencial e potências de t) | A EDO é separável, e o erro numérico passa a ser medido contra a solução exata |
| 2026-12-23 | A inflexão é marcada como "não atingida" quando a solução não passa por ela | `f'(P) = 0` só é inflexão da trajetória que cruza esse valor |
| 2026-12-23 | A suíte E2E roda com `verify_harness.py --e2e` | O gate comum não depende de navegador |
| 2026-12-23 | Identidade visual trocada para quadro de sala de aula, com ação em verde-quadro | Pedido do usuário; o Knowledge 03 foi atualizado |
| 2026-12-23 | Rascunho do Estúdio salvo no navegador, por pessoa, turma e exercício | Prevenção de erro (Nielsen); some ao publicar |
| 2026-12-23 | Cor do RK4 mantida em `#0F5C6E`, com saturação abaixo do recomendado para gráficos | Definida na especificação; distingue-se bem de Euler, inclusive para daltônicos, e há legenda |
| 2026-12-23 | Professor gerencia só os alunos que cadastrou; quem se cadastrou sozinho pode apenas ser removido da turma | Evita que um cadastro falso de professor tome contas de alunos |
| 2026-12-23 | SIAPE e matrícula são conferidos só no formato | Não há integração com a base da instituição |
| 2026-12-23 | A tela inicial passou a ser Aulas | O percurso começa pelo problema, não pelo editor de equações |
| 2026-12-23 | Correção das aulas no navegador | São atividades formativas; o servidor registra tentativas, não dá nota |
| 2026-12-23 | Token de renovação saiu do `localStorage` para cookie HttpOnly com rotação | Um XSS não consegue mais levar a sessão |
| 2026-12-23 | A API não inicia em produção com configuração insegura | Evita publicar com segredos padrão |
| 2026-12-23 | Busca da conta e envio do link de recuperação acontecem depois da resposta | Nem o texto nem o tempo revelam se a conta existe |
| 2026-12-23 | Conta sem e-mail é recuperada por um link gerado com `python -m app.recovery_link`, no servidor | Sem e-mail não há como confirmar a identidade pela internet |
| 2026-12-23 | Limites de tentativas no PostgreSQL (`RATE_LIMIT_BACKEND=postgres`), sem Redis | O banco já existe, e o volume é baixo |
| 2026-12-23 | Sem banco, o limite volta a ser contado na memória de cada processo | Recusar tudo derrubaria o sistema; liberar tudo abriria a porta a ataques |
| 2026-12-23 | Modelos do `local_onnx` baixados ao montar a imagem, com SHA-256 conferido | O contêiner é somente leitura, e o pacote baixa sem conferir |
| 2026-12-23 | Durante o arraste, o gráfico é uma prévia em canvas (`lab/preview.ts`); o Plotly redesenha ao parar | O `Plotly.react` leva de 50 a 100 ms por quadro com a CPU pela metade; a prévia fica em 16,7 ms |
| 2026-12-23 | Python mantido em 3.12; TypeScript 7.1 e Node.js 26 adotados | O `rapid-latex-ocr` exige `numpy<2`, sem pacote para o Python 3.13 |
| 2026-12-23 | Passos da resolução em blocos visuais, guardados em Markdown com `$$` | O aluno não precisa saber LaTeX, e o conteúdo antigo continua válido |
| 2026-12-23 | A solução do aluno é conferida derivando-a numericamente no navegador (`engine/verify.ts`) | Aceita qualquer forma equivalente, inclusive de equações sem solução conhecida pelo sistema |
| 2026-12-23 | Enunciado em editor visual (TipTap), guardado em Markdown | O professor vê o que a turma verá; exercícios antigos continuam válidos |
| 2026-12-23 | Dúvidas em conversa particular por aluno e turma, atualizada a cada 8 s | Dúvida exposta à turma inibe quem mais precisa; a consulta periódica dispensa WebSocket |
| 2026-12-23 | Encerrar a conta apaga as dúvidas do aluno | São particulares, diferente do que ele publica no mural |
| 2026-12-23 | Soluções de uma rodada aberta são sigilosas entre os alunos, por regra do servidor | O projeto quer que cada acadêmico busque a própria solução |
| 2026-12-23 | Problemas prontos ficam no frontend, com gabarito conferido por teste contra a solução numérica | Conteúdo versionado e verificável; o gabarito só aparece ao professor, mas está no código aberto |
| 2026-12-23 | Segunda ordem isolada no servidor (`x'' = f`) e integrada no navegador como sistema de duas equações | Mantém a regra de cálculo no cliente e aceita a equação como se escreve em aula |
| 2026-12-23 | Calor e corda em tela própria, com série de Fourier e diferenças finitas lado a lado | A solução depende de x e t; o Estúdio de curvas não a representa |
| 2026-12-23 | Caderno de pesquisa particular, com exportação em LaTeX além de PDF | Quem publica costuma receber modelos em LaTeX; o texto é do acadêmico até ele compartilhar |
| 2026-12-23 | O nginx usa só o último endereço de `X-Forwarded-For`, e só se a conexão vier da rede privada | É o que o proxy com HTTPS escreveu; os anteriores vêm de quem acessa |
| 2026-12-23 | Em IPv6, os limites contam por rede `/64` | É a menor rede entregue a um cliente, que pode trocar de endereço dentro dela |
| 2026-12-23 | A conferência aceita até 1% de diferença nas constantes, medida pelo erro retroativo (Knowledge 01) | Comparar as curvas confundiria arredondamento com um termo pequeno esquecido |
| 2026-12-23 | O endereço da página diz o que está aberto no Estúdio, e o conteúdo é sempre buscado por ele | Recarregar soltava o exercício, e a solução saía sem o sigilo da rodada |
| 2026-12-23 | A equação de um problema pronto fica só com o professor, por regra do servidor; a escrita por ele em um exercício próprio vai para a turma, salvo se desmarcar | No problema pronto, chegar à equação é a tarefa; no próprio, o professor a escreve para ser resolvida |
| 2026-12-23 | Com a equação oculta, a solução exata e o diagnóstico esperam a solução do aluno conferir, ou o prazo | Equilíbrios, inflexão e período são perguntas dos enunciados. É um cuidado didático, não uma barreira: o Estúdio livre mostra tudo |
| 2026-12-23 | O caderno pertence ao autor, e não à turma; as figuras têm a própria referência ao arquivo | O trabalho escrito dura mais que a turma, e a exportação não pode depender de um gráfico que alguém excluiu |
| 2026-12-23 | O caderno guarda no navegador, por aba, o que não chegou ao servidor, e nunca grava por cima de uma versão mais nova | Rede instável e duas abas abertas são uso comum, e o texto precisa sobreviver às duas |
| 2026-12-23 | Toda letra de uma equação é um número real, e a solução exata só aparece enquanto confere com a equação | Supor valores positivos trocava \|x\| por x. A validade da fórmula depende do valor inicial, que só a interface conhece |
| 2026-12-23 | Uma rodada aberta só encerra antes da hora com uma indicação explícita, pelo relógio do servidor | Um engano no ano abria as soluções, e o que alguém viu não volta a ser segredo |
| 2026-12-23 | Se o arquivo de uma aba não chega, a página recarrega sozinha uma vez, e só se o servidor responder | Uma atualização troca os nomes dos arquivos; sem rede, recarregar trocaria o sistema pela tela de erro do navegador |
| 2026-12-23 | A consulta periódica de uma conversa repete os últimos 5 segundos, e a tela junta pelo id | Uma mensagem pode terminar de ser gravada depois da consulta com um horário anterior a ela, e ficaria perdida |
| 2026-12-23 | Os PDFs levam as fontes Arimo e DejaVu Sans dentro do arquivo | As fontes padrão do PDF não têm letras gregas nem símbolos. A Arimo tem o desenho e as larguras da Helvetica, usada antes |
| 2026-12-23 | A API não registra acessos em produção; o nginx registra, sem o texto das buscas | O texto pode ser o nome de um aluno, e os acessos empurrariam a auditoria para fora do limite dos registros |
| 2026-12-23 | O CI monta as imagens e testa um sistema recém-instalado (`scripts/test_production.py`); a imagem com o leitor local, só quando algo dela muda | Um erro no nginx, no Dockerfile ou no Compose só aparecia no servidor. A imagem do leitor é grande demais para cada PR |
| 2026-12-24 | A cópia de segurança usa só o `pg_dump` e o `tar` das imagens, e os scripts, só a biblioteca padrão do Python | Precisa funcionar com a API parada, em versões antigas do sistema e em um servidor sem nada instalado |
| 2026-12-24 | A restauração carrega a cópia ao lado dos dados atuais e só depois os troca | Uma cópia danificada, de versão mais nova ou grande demais para o disco não pode derrubar o sistema que está no ar |
| 2026-12-24 | A atualização é feita por `scripts/update.py`, que muda o banco antes de trocar os contêineres | O `docker compose up` tira a API do ar primeiro: se a migração falha, o sistema fica parado |
| 2026-12-24 | Sessões e links de recuperação ficam fora da cópia | Restaurados, dariam acesso a quem já tinha saído do sistema |
| 2026-12-24 | Excluir um problema de rodada aberta torna privadas as soluções já entregues; tirá-lo da rodada as abre, com aviso | Quem exclui costuma publicar o problema de novo, corrigido, e as soluções entregariam a resposta |
| 2026-12-24 | O professor exclui qualquer envio ou comentário da turma, e a exclusão fica na auditoria | Um comentário ofensivo ou um documento pessoal precisa sair na hora, e o aluno pode perguntar o que houve |
| 2026-12-24 | Duas fotos são tratadas por vez, e a API tem 1 GB de memória em produção | Medido com 40 fotos chegando juntas: a API chega a 545 MB com fotos de 12 megapixels e a 900 MB com as de 24. Antes, com o mesmo limite, ela caía |
| 2026-12-24 | JPEG acima de 25 megapixels é guardado na metade da largura e da altura | Uma foto de 48 megapixels ocupava 600 MB ao ser aberta. A metade ainda dá uns 340 pontos por polegada em uma folha A4 |
| 2026-12-24 | Na rodada aberta, vale uma entrega por problema, corrigida no lugar; depois do prazo, ela não muda | As versões repetidas abriam juntas. Depois do prazo, os colegas já viram as soluções uns dos outros |
| 2026-12-24 | Um envio aceita várias fotos | Quem resolve no papel tem mais de uma página, e com uma entrega por problema a segunda tomaria o lugar da primeira |
| 2026-12-24 | Turma arquivada recusa mudanças, mas deixa excluir e redefinir a senha dos alunos | Um documento enviado por engano precisa sair a qualquer momento, e quem esquece a senha precisa de uma nova para consultar a turma |
| 2026-12-24 | O rascunho do Estúdio fica no servidor, com a mesma gravação automática do caderno | Quem começa no laboratório continua em casa. Um só código cuida de rede ruim, de duas abas e da saída da conta |
| 2026-12-24 | Os avisos por e-mail saem de um ciclo dentro da API, sem fila nem outro serviço | Quem instala tem um servidor só. O estado do banco diz o que falta avisar, e uma trava evita envio repetido |
| 2026-12-24 | Os avisos começam ligados, vão só a alunos e não trazem conteúdo | Quem precisa deles é quem não abre o sistema. O e-mail pode ser lido por outra pessoa |
| 2026-12-24 | Cada caderno tem uma pessoa que escreve; coautores entram na autoria | Cada gravação leva o caderno inteiro, e dois autores digitando entrariam em conflito a cada frase. Escrever juntos pede salvar por parte ou edição simultânea, com outro serviço no servidor. Vale rever quando um grupo usar o caderno |
| 2026-12-24 | O LaTeX sai na classe `article`, sem modelos de eventos ou revistas | O CNMAC publica uma classe por edição, e revistas de educação matemática pedem Word ou um arquivo sem nomes. O texto entre `\begin{document}` e `\end{document}` cabe em qualquer modelo, e dá para baixar sem identificação |
| 2026-12-24 | A derivada é isolada sobre o texto que a pessoa escreveu, e não pelo SymPy | A tela mostra a passagem. O SymPy reordena as letras e divide cada parcela, e o aluno não reconheceria a própria equação |
| 2026-12-24 | As contas são lidas em outro processo, com 5 s e 512 MB no máximo | O SymPy segura o interpretador, e uma conta longa atrasaria a API inteira. São até dois processos, com cerca de 90 MB ao todo, e cada pessoa ocupa um por vez. Custa menos de 1 ms a mais por conta |
| 2026-12-24 | Um passo é conferido derivando os dois lados, contra o modelo e não contra o passo anterior | Derivar elimina as integrais e a constante, e não exige resolver nada. Comparar com o passo anterior aprovaria a continuação de um erro |
| 2026-12-24 | Em calor e corda, só a fórmula dos coeficientes é conferida | Avaliado: é onde os alunos mais erram, e a integral numérica já está na tela. Conferir a série `u(x, t)` pediria ler somatórios, e a integral que define o coeficiente, integrais entre limites fixos |
| 2026-12-24 | As fórmulas têm descrição própria em português, e não MathML | O leitor de tela precisaria de um componente extra para ler MathML, e o do MathJax não tem português. O texto pronto funciona em qualquer leitor, inclusive no celular |
| 2026-12-24 | Um sistema é uma fórmula só, com `cases`, e cada equação tem o próprio campo na tela | Mural, biblioteca, rascunho, PDF e leitor de tela já guardam e mostram uma fórmula. Duas colunas mudariam todos eles |
| 2026-12-24 | No modelo pronto de predador e presa, a constante é k, e não d | `dxy` ao lado de `dy/dt` confunde quem lê. Se a pessoa digita d, a conferência tenta as duas leituras |
| 2026-12-24 | Em um sistema, o diagnóstico oculto aparece quando confere uma relação entre as funções | Raramente há fórmula para cada função, e sem isso ele só apareceria no fim do prazo |
| 2026-12-24 | Laplace entra pela função degrau, e as exatas, pela forma dy/dx isolada | Avaliado: a transformada é um meio de resolver, e quem a usa confere a solução final. A curva implícita já é conferida como relação entre x e y |
| 2026-12-24 | As aulas viram percursos, com ritmo por percurso em `released_lessons` (JSON) e o percurso na chave das respostas | O professor libera e acompanha cada um separadamente. O conteúdo continua só no cliente, e o servidor recusa um percurso que não conhece |
| 2026-12-24 | A lista abre no percurso da última resposta, e os demais ficam em abas | O aluno continua de onde parou com um clique, e mais de um percurso aparece desde o começo |
| 2026-12-24 | O decaimento começa com um jogo de dados | A chance constante de cada átomo explica por que some uma fração, e não uma quantidade fixa. Os lançamentos da turma, juntos, mostram a regra aparecer do acaso |
| 2026-12-24 | Os testes comparam a base de conhecimento com o código: tabelas, rotas, tipos e funções (`test_harness.py`) | Ela é lida antes de cada mudança, e quatro colunas e três rotas já faltavam sem ninguém notar |
| 2026-12-24 | O gate procura os leitores do SymPy na árvore do código, e não no texto | Os comentários explicam por que eles são proibidos, e um apelido no `import` escaparia da busca por texto |
| 2026-12-24 | O Gemini padrão passa a ser o `gemini-flash-lite-latest` | Acertou o mesmo que o modelo maior nas 12 imagens comparadas, em 2 s em vez de 25. A chave gratuita aceita centenas de leituras por dia, contra 20 |
| 2026-12-24 | O aviso de leitura incerta aparece abaixo de 0,9, e o prompt diz o que é `confidence` | Com o prompt antigo e o limite de 0,7, ele não apareceu em nenhuma de 23 leituras erradas |
| 2026-12-24 | `Gm/4x^2` é recusado, com explicação | O leitor escolhia calado um denominador diferente do que a pessoa escreveu, e o gráfico saía errado |
| 2026-12-24 | No PDF, o espaço vai junto da palavra anterior, e a fórmula se alinha pela linha de base, com o `x` da altura do `x` do texto | Um espaço solto passava para o começo da linha seguinte. Centralizada na linha, a fórmula ficava baixa, porque o react-pdf põe a folga da entrelinha toda embaixo da letra; e no caderno ela tinha 10 pontos em um texto de 11 |
| 2026-12-24 | Abaixo de 1024 px, a barra mostra a turma, as abas e `Mais`, com as outras ações | Ela ocupava 228 dos 844 px de um celular, e o nome da turma aparecia cortado. Ajuda, conta e código são pouco usados ali, e em `Mais` cada um tem o nome por extenso |
| 2026-12-24 | O gráfico sombreia a população negativa e só mostra o começo dela | Com a pesca acima do limite, a queda ocupava dois terços do gráfico, sem dizer que o modelo tinha deixado de valer |

## Leitura de equações com o Gemini real

Medida em 24/12/2026, com o `gemini-flash-lite-latest` (3.5 Flash-Lite nesse dia). Certa é a leitura que o sistema entende como a mesma equação, sem nenhuma correção.

| Material | Certas | Observação |
| --- | --- | --- |
| Impressa, nítida | 19 de 19 | Os modelos do Estúdio e outras, inclusive sistemas |
| Impressa, digitalizada | 18 de 18 | Torta, cinza e com ruído |
| À mão, em caderno | 49 de 70 | |
| À mão, em lousa | 50 de 70 | |

- **Tempo:** cerca de 2 s; o maior foi 7 s.
- **Erros:** quase todos são letras parecidas, como `x` e `X`, `G` e `6`, `γ` e `y`. Em 6 dos 41, só o tamanho da letra mudou.
- **Aviso de leitura incerta:** apareceu em 21 das 41 erradas e em 7 das 99 certas.
- **Impressas e sistemas:** podem ir direto ao gráfico. À mão, a conferência com a imagem é indispensável.
- **Material:** a letra é de gente de verdade, do conjunto [MathWriting](https://github.com/google-research/google-research/tree/master/mathwriting) (Google, CC BY-NC-SA 4.0), mas as fotos foram simuladas. Como o conjunto é do Google, pode ter feito parte do treino do modelo.
- **Caminho:** a medição usou o endereço compatível com OpenAI, do mesmo modelo. O pedido no formato do sistema foi aceito pela API até a conferência da chave.

## Ainda não verificado

- Fotos reais de lousa e de caderno: a letra testada é real, mas as fotos foram simuladas.
- `gemini` com a chave no cabeçalho que o sistema usa: falta uma leitura completa por esse caminho.
- Escrita à mão com o `local_onnx`, que foi treinado com texto impresso. Sistemas tipografados ele leu, nem sempre sem erro.
- Envio por SMTP a um provedor real: testado só com servidor simulado.
- Descrição das fórmulas com NVDA, no Windows, e com o leitor de um celular: conferida só na árvore de acessibilidade do Chromium.
- Cloudflare R2: o `S3Storage` foi validado com MinIO real, mas o R2 exige uma conta.
- Cópia, restauração e atualização em um servidor Windows: testadas só no Linux.
