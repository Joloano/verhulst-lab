# Knowledge 02 — Backend FastAPI, Banco de Dados e OCR

## 1. Stack Backend
- Python 3.12+, FastAPI, Uvicorn, Pydantic v2, pydantic-settings
- SQLAlchemy 2.0 (async com `asyncpg`), Alembic para migrações
- PostgreSQL 16 (via `docker-compose.yml`)
- Storage abstrato (`StorageService`): `LocalFilesystemStorage` em dev/testes e `S3Storage` (MinIO/R2) em produção
- Autenticação: JWT de acesso (15 min) e token de renovação opaco em cookie HttpOnly, com rotação (`refresh_sessions`); hash `argon2` (via `pwdlib`)
- Qualidade: `ruff`, `mypy --strict` (em `app/services/`), `pytest` + `pytest-asyncio` + `httpx`

## 2. Schema PostgreSQL (Resumo Canônico)
- `users (id UUID PK, name, registration VARCHAR(20) UNIQUE NULL, email UNIQUE NULL, password_hash, role ENUM('PROFESSOR','STUDENT'), created_by_id FK->users NULL, must_change_password, token_version, deleted_at NULL, muted_notices JSONB, created_at)`. `registration` é o SIAPE (7 dígitos) do professor ou a matrícula do aluno.
- `classrooms (id UUID PK, title, description, invite_code VARCHAR(12) UNIQUE, professor_id FK->users, archived_at NULL, released_lessons JSONB, created_at)`. `released_lessons` diz até qual aula cada percurso está aberto
- `classroom_members (classroom_id FK, user_id FK, joined_at, PK(classroom_id, user_id))`
- `rounds (id UUID PK, classroom_id FK, title, focus, deadline, meeting_at NULL, meeting_place, created_at)`
- `exercises (id UUID PK, classroom_id FK, author_id FK, round_id FK NULL, title, statement_md, canonical_latex, default_params JSONB, shares_model, created_at)`
- `submissions (id UUID PK, exercise_id FK NULLABLE, classroom_id FK, author_id FK, kind ENUM('INTERACTIVE','PDF','IMAGE'), title, steps_md, theory_md, equation_latex, params_json JSONB, visibility ENUM('CLASS_FEED','PRIVATE'), edited_at NULL, created_at)`
- `attachments (id UUID PK, owner_type ENUM('EXERCISE','SUBMISSION'), owner_id UUID, classroom_id FK, original_filename, storage_key, mime_type, size_bytes, page_count INT NULL, created_at)`
- `saved_graphs (id UUID PK, classroom_id FK, author_id FK, exercise_id FK NULLABLE, source_attachment_id FK NULLABLE, source_page_number INT NULL, crop_rect JSONB NULL, raw_ocr_latex TEXT NULL, confirmed_latex TEXT NOT NULL, equation_type ENUM('ODE_1ST','ODE_2ND','EXPLICIT_FN','SYSTEM','PDE'), rhs_expression TEXT NOT NULL, params_json JSONB NOT NULL, view_config_json JSONB NOT NULL, snapshot_storage_key TEXT NOT NULL, title VARCHAR(160), private, created_at)`. `private` marca o que a turma não pode ver, como o recorte de um envio em sigilo
- `refresh_sessions (id UUID PK, user_id FK, token_hash UNIQUE, previous_hash, rotated_at, expires_at, created_at)`
- `rate_limits (key PK, hits, expires_at)`: `key` é um hash, porque a chave pode conter IP ou matrícula
- `sent_notices (user_id FK, kind, subject, sent_at, PK(user_id, kind, subject))`: avisos que já saíram, guardados por 14 dias para não se repetirem
- `password_resets (id UUID PK, user_id FK, token_hash UNIQUE, account_state, expires_at, created_at)`
- `activity_responses (classroom_id FK, user_id FK, path, lesson, step, answer JSONB, solved, finished, first_try, attempts, hints_used, wrong_answers JSONB, feedback, updated_at, PK(classroom_id, user_id, path, lesson, step))`. `path` é o percurso de aulas, um dos `LessonPath`
- `messages (id UUID PK, classroom_id FK, student_id FK, author_id FK, body TEXT, read_at NULL, created_at)`: uma conversa por aluno em cada turma, visível só a ele e ao professor
- `notebooks (id UUID PK, classroom_id FK NULL ON DELETE SET NULL, author_id FK, title, content JSONB, shared, feedback, feedback_at NULL, feedback_seen_at NULL, updated_at, created_at)`: do autor, dentro ou fora da turma; o professor dela só lê se ele compartilhar
  `content` traz autores e orientadores em ordem, cada um com nome, instituição e e-mail opcionais, além das seções, referências e figuras
- `notebook_images (notebook_id FK, graph_id, title, storage_key, PK(notebook_id, graph_id))`: gráfico usado como figura. Aponta para o mesmo arquivo do gráfico, que só é apagado quando nem gráfico nem figura o usam (`unused_files`, em `services/notebooks.py`)
- `drafts (user_id FK, classroom_id FK, slot, content TEXT, updated_at, PK(user_id, classroom_id, slot))`: trabalho em andamento no Estúdio, só do autor. `slot` diz de onde ele partiu: o id do exercício, `solucao-<id>`, `grafico-<id>`, `livre`, `calor` ou `corda`. O servidor não interpreta o conteúdo
- `comments (id UUID PK, submission_id FK, author_id FK, body TEXT, created_at)`

Regras de uma entrega por problema:
- Com a rodada aberta, um segundo `POST` do aluno para o mesmo problema recebe 409: a correção é por `PUT`. O que o professor publica não é entrega.
- Com ela encerrada, a entrega não muda mais (`locked`, 409 no `PUT`). Uma nova versão vai para o mural como outro envio.
- A lista da rodada mostra uma por aluno em cada problema: a última dentro do prazo ou, sem nenhuma, a última. Quem publica depois de ver as soluções dos colegas não troca a que chegou a tempo.

Avisos por e-mail (`app/services/notices.py`):
- Um ciclo, a cada cinco minutos, procura o que já devia ter sido avisado: rodada aberta com problemas, véspera de prazo para quem ainda deve uma entrega, resposta do professor não lida e devolutiva não aberta. Não há fila: o que decide é o estado do banco, e uma parada do servidor só atrasa os avisos.
- Os avisos esperam dez minutos, para o professor terminar a rodada e para quem está com a tela aberta ler antes.
- Vão só a alunos com e-mail, que os desligam um a um em `PUT /auth/me/notices`. Nenhum traz o conteúdo da mensagem.
- `sent_notices` impede a repetição, e uma trava do PostgreSQL deixa um processo por vez enviar.

Turma arquivada:
- Fica só para leitura: `member_classroom` recusa (409) todo `POST`, `PUT` e `PATCH`, e por isso uma rota nova já nasce recusando. Quem precisa de exceção pede `even_archived`: marcar mensagens como lidas, reabrir a turma e cuidar das contas dos alunos.
- Excluir continua possível, para tirar um documento enviado por engano. O caderno é da pessoa e continua mudando.

Fotos e PDFs recebidos (`app/services/uploads.py`):
- Dois arquivos são tratados por vez. Os demais esperam sem ser lidos: o corpo do pedido fica em `/tmp`.
- A foto perde os metadados na mesma imagem aberta, sem cópia. Um JPEG acima de 25 megapixels é guardado na metade da resolução.
- O leitor local de equações lê uma por vez.

Regras de exclusão (`app/services/removal.py`):
- Excluir a turma apaga tudo o que há nela, menos os cadernos e as imagens que eles usam. Das contas que o professor criou, saem as que ficaram sem turma e sem nada feito.
- Excluir não revela nada: o que a turma não via continua sem ver. Os gráficos recortados de um envio privado ou em sigilo ficam com `private`. Excluir um problema de rodada aberta torna privadas as soluções dele, porque o professor pode publicá-lo de novo.
- Um envio leva junto o arquivo e os comentários. Um exercício não leva as soluções: elas perdem só o vínculo.
- `attachments` não tem chave estrangeira para o dono: quem apaga o dono apaga também as linhas dela.
- Os arquivos saem do storage depois da transação, por `delete_files`. Uma falha vai para a auditoria e não desfaz a exclusão.

Regras de que a cópia de segurança (`scripts/backup.py`) depende:
- O arquivo é gravado antes do registro dele no banco. A cópia leva o banco e depois os arquivos, e com essa ordem nenhum registro fica sem arquivo.
- Tabelas com dados temporários, como sessões e links de recuperação, ficam fora da cópia. Ao criar outra, inclua-a em `TEMPORARY`.

Constraint crítica em `saved_graphs`: quando `source_attachment_id IS NOT NULL`, validar `crop_rect` contendo `x, y, w, h` floats com `0 <= x <= 1`, `0 <= y <= 1`, `0 < w <= 1`, `0 < h <= 1`.

## 3. Endpoints REST (`/api/v1`)
Auth & Turmas:
- `POST /auth/register`, `POST /auth/login` (`login` = SIAPE, matrícula ou e-mail), `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/signup`
- Recuperação: `GET /auth/password-reset` (se está ativa), `POST /auth/password-reset` (sempre 202), `POST /auth/password-reset/confirm`
- `GET /health`: 200 só se o banco responde em 3 segundos; senão, 503. É publicada pelo nginx, para monitores, e usada na verificação dos contêineres. Aceita qualquer `Host`
- Rodadas: `GET`/`POST /classrooms/{id}/rounds`, `PUT`/`DELETE /rounds/{id}`. Em uma rodada aberta, o `PUT` recusa (409) um prazo que já passou; com `closes: true`, ele a encerra, pelo relógio do servidor. Enquanto o prazo não termina, envios, anexos, comentários e gráficos dos problemas só aparecem ao autor e ao professor (`services/access.py`)
- Cadernos: `GET`/`POST /notebooks` (os da própria pessoa), `GET /classrooms/{id}/notebooks` (os compartilhados com o professor), `GET`/`PUT`/`DELETE /notebooks/{id}` (o `PUT` leva a versão lida em `base` e devolve 409 se outra aba salvou antes), `GET /notebooks/{id}/figures/{gráfico}`, `PUT /notebooks/{id}/feedback` (o professor), `POST /notebooks/{id}/feedback/read` (o autor, ao abri-la). Para escrever, `GET /submissions/mine` e `GET /graphs/mine` trazem o que a pessoa fez em qualquer turma
- Rascunhos: `GET`/`PUT /classrooms/{id}/drafts/{slot}`. O `PUT` leva em `base` a versão lida e devolve 409 se outro aparelho gravou antes; `content: null` apaga
- Dúvidas: `GET /classrooms/{id}/conversations` (todas para o professor, só a própria para o aluno), `GET`/`POST /classrooms/{id}/conversations/{student_id}` (50 mensagens por vez; `before` traz as anteriores a uma delas), `GET /classrooms/{id}/conversations/{student_id}/changes?since=` (só o que foi escrito ou lido desde `as_of`, devolvido em cada resposta), `POST /classrooms/{id}/conversations/{student_id}/read`
- Aulas: `GET /classrooms/{id}/lessons`, `PUT /classrooms/{id}/lessons/release` (percurso e até qual aula), `GET /classrooms/{id}/lessons/{percurso}/overview`, `PUT /classrooms/{id}/lessons/{percurso}/{aula}/{etapa}`, `PUT /classrooms/{id}/lessons/{percurso}/{aula}/{etapa}/feedback/{aluno}`
- Própria conta: `GET /auth/me`, `PATCH /auth/me`, `POST /auth/me/password`, `POST /auth/me/delete` (as três últimas exigem a senha atual)
- Alunos, só para o professor dono: `GET`/`POST /classrooms/{id}/students`, `PATCH`/`DELETE /classrooms/{id}/students/{student_id}`, `POST /classrooms/{id}/students/{student_id}/reset-password`
- `POST /classrooms` (somente PROFESSOR), `POST /classrooms/join` (via `invite_code`), `GET /classrooms`, `GET /classrooms/{id}`
- Só o professor dono: `PATCH /classrooms/{id}` (nome, descrição e `archived`), `POST /classrooms/{id}/invite-code` (troca o convite; o anterior deixa de funcionar) e `DELETE /classrooms/{id}`

Regras das contas:
- O professor só edita ou redefine a senha de contas que ele criou (`created_by_id`). Como qualquer pessoa pode se cadastrar como professor, sem isso daria para tomar a conta de um aluno.
- Matrícula já existente devolve 409, sem revelar de quem é. Esse aluno entra pelo código da turma.
- Senha provisória aparece uma única vez e só permite trocar a senha (`must_change_password`).
- Trocar ou redefinir a senha aumenta `token_version` e encerra as sessões abertas.
- O link de recuperação deixa de valer se a senha ou o e-mail mudarem. O token vai no fragmento da URL, e o endereço vem de `PUBLIC_URL`, nunca do cabeçalho `Host`.
- Remover o aluno só exclui a conta se ela foi criada por aquele professor e está sem uso. Conta encerrada pelo dono é anonimizada: o que a turma via permanece, com o nome dos arquivos trocado. O que era só da pessoa é apagado: cadernos, dúvidas, envios e gráficos privados e respostas das aulas. Tabela nova com dados de uma só pessoa entra em `close_account`.

Exercícios, Mural & Anexos:
- `POST /classrooms/{id}/exercises` (multipart ou JSON + upload PDF/imagem)
- Sem `shares_model`, a equação do exercício é só do professor: o aluno recebe `canonical_latex: null`, `model_hidden: true` e, dos parâmetros, apenas a escala do gráfico (`exercise_out`, em `schemas.py`). Os valores também são resposta
- `GET /classrooms/{id}/feed` (lista unificada paginada de exercícios e soluções compartilhadas no grupo)
- `POST /classrooms/{id}/submissions` (envio rápido de solução interativa, PDF gerado ou foto do caderno)
- `POST /submissions/{id}/comments`
- `PUT /submissions/{id}` (só o autor): troca o conteúdo pelo corrigido e guarda `edited_at`. Sem `file`, os arquivos atuais continuam; com ele, os novos tomam o lugar de todos. O id e os comentários ficam
- `file` pode vir repetido no `POST` e no `PUT`: um PDF ou até 10 fotos, na ordem das páginas
- `DELETE /submissions/{id}` e `DELETE /comments/{id}` (quem publicou ou o professor da turma), `DELETE /exercises/{id}` (só o professor)
- `GET /attachments/{id}` (nome, tipo e páginas do arquivo)
- `GET /attachments/{id}/file` (stream autenticado verificando pertencimento à turma)
- `GET /attachments/{id}/graphs` (retorna todos os `saved_graphs` ancorados naquele PDF/foto para renderizar pinos clicáveis)

Motor Matemático & Recorte OCR:
- `POST /math/parse` — `{ "latex": "..." }` -> retorna AST normalizada, tipo, rhs_expression, forma fechada (se houver) e parâmetros com defaults.
- `POST /math/step` — um passo da resolução, com as letras da equação que a pessoa resolve -> as igualdades dele, cada uma como equação ou como relação entre dois lados (Knowledge 01).
- `POST /ocr/equation` — `multipart/form-data` com `image` (PNG recortado em alta resolução) + contexto opcional -> chama `EquationOCRProvider` e já encadeia `math_parser`, devolvendo `{ raw_latex, confidence, parsed_math, warnings }`.
- `POST /classrooms/{id}/graphs` — salva gráfico gerado (do Estúdio ou de um recorte) com snapshot PNG e âncora opcional `(source_attachment_id, source_page_number, crop_rect)`.
- `GET /classrooms/{id}/graphs`, `GET`/`DELETE /graphs/{id}`, `GET /graphs/{id}/snapshot` (a imagem)

## 4. Estratégia Plugável de OCR (`backend/app/services/ocr/`)
Interface abstrata:
`async def extract_latex(self, image_bytes: bytes) -> OCRResult`
Implementações obrigatórias:
1. `GeminiVisionOCRProvider` (`OCR_PROVIDER=gemini`): envia o recorte PNG com prompt estrito pedindo JSON `{ "latex": "...", "confidence": 0.95 }` sem markdown extra; excelente para manuscrito de caderno, lousa e PDF escaneado. O que a API real ensinou, medido em `PROGRESS.md`:
   - O padrão é o `gemini-flash-lite-latest`. O modelo maior acertou o mesmo, levou dez vezes mais tempo e tem uma cota gratuita de 20 leituras por dia.
   - Ela recusa com 503 em picos de uso, e uma nova tentativa segundos depois costuma passar. São até três, em no máximo 45 s, porque o nginx desiste em 60.
   - 429 pode ser o limite do minuto, que vira 503 e "Tente de novo", ou o do dia, que vira 403. A interface oferece tentar de novo só no que é passageiro (`isTemporary`, em `api/client.ts`).
   - `confidence` só ajuda porque o prompt diz o que ela significa. Abaixo de 0,9 (`LOW_CONFIDENCE`), a tela avisa que a leitura é incerta. Mudou o prompt ou o modelo? Meça de novo.
   - A barra de um comando pode vir sem escape no JSON, e `\frac` chega como um caractere de controle e `rac`. `_LOST_BACKSLASH` a devolve.
2. `LocalOnnxOCRProvider` (`OCR_PROVIDER=local_onnx`): adaptador opcional para `rapid-latex-ocr` em CPU (bom para PDFs tipografados, sem custo de API).
3. `MockOCRProvider` (`OCR_PROVIDER=mock`): determinístico para CI, testes de integração e desenvolvimento offline; suporta cabeçalho `X-Mock-Latex` em ambiente de teste para simular qualquer equação ou falha de leitura.
