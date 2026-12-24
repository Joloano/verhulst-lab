<div align="center">

# Verhulst Lab

**Equações diferenciais a partir de problemas.**

O professor propõe, cada um resolve por conta própria, e a turma apresenta e discute.

[![CI](https://github.com/Joloano/verhulst-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/Joloano/verhulst-lab/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Joloano/verhulst-lab/actions/workflows/codeql.yml/badge.svg)](https://github.com/Joloano/verhulst-lab/actions/workflows/codeql.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-1f6048)
![React 19](https://img.shields.io/badge/React-19-0f5c6e)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-6b4527)

![Tela de entrada, com a curva logística desenhada em um quadro de giz](docs/images/login.png)

</div>

## A ideia

Um osso tem 30% do carbono-14 de um animal vivo. Quando ele morreu?

Em vez de começar pela fórmula, o Verhulst Lab começa pela pergunta. O aluno prevê, transforma o problema em equação, resolve e confere se a resposta faz sentido. A teoria aparece quando ele precisa dela.

O sistema apoia a metodologia de resolução de problemas no estudo de equações diferenciais, do decaimento radioativo à corda de um violão.

## Uma rodada, do problema ao trabalho escrito

1. **Propor.** O professor cria a rodada, com a teoria em foco, o prazo e o encontro para dúvidas, e escolhe problemas prontos ou escreve os seus.
2. **Resolver em sigilo.** Até o prazo, ninguém vê a solução dos colegas. Quem travar tira a dúvida em particular com o professor.
3. **Apresentar.** Terminado o prazo, as soluções abrem juntas. Em tela cheia, cada um mostra o problema, a teoria que usou, um passo por vez e o gráfico.
4. **Escrever.** No caderno de pesquisa, a solução vira um trabalho com roteiro, figuras e referências, exportado em PDF ou LaTeX. O caderno é de quem o escreve e continua com ele depois da turma.

![Rodadas da turma, com prazo, entregas e apresentações](docs/images/rodadas.png)

### Problemas prontos, na ordem da teoria

| Etapa | Problemas |
| --- | --- |
| 1. Modelar e separar variáveis | Datar um fóssil, esfriar um café, reação química |
| 2. Lineares e exatas | Mistura em um tanque, queda com resistência, circuito RL, trilha de nível |
| 3. Equilíbrio e estabilidade | População de um lago, cota de pesca |
| 4. Segunda ordem, vibrações e Laplace | Amortecedor gasto, ressonância, pêndulo, carga em uma passarela |
| 5. Sistemas de duas equações | Predador e presa, epidemia |
| 6. Equações parciais | Calor em uma barra, corda vibrante |

Cada um traz gabarito e leitura indicada, só para o professor. A equação também fica só com ele, a menos que escolha entregá-la: chegar a ela faz parte do problema. Os valores do gabarito são conferidos por testes.

## O que mais dá para fazer

### Aprender com aulas guiadas

São três percursos, e cada um parte de um problema: quantos peixes haverá em um lago, quanto resta do césio de Goiânia, como medir a massa de quem flutua no espaço. Cada erro previsível tem o seu próprio retorno, há dicas graduais, e ninguém fica preso. O que o aluno descobre vai sendo anotado no quadro ao lado.

![Etapa de uma aula, com o quadro de anotações ao lado](docs/images/aula.png)

O percurso principal é o da **equação logística**, em oito aulas:

| Aula | Pergunta | O que se constrói |
| --- | --- | --- |
| 1 | Quantos peixes haverá no lago? | Derivada como ritmo e modelo exponencial |
| 2 | O que freia o crescimento? | Equação logística |
| 3 | Dá para ler o futuro sem resolver? | Equilíbrios, estabilidade e inflexão |
| 4 | Quando o lago chega à metade? | Separação de variáveis e a curva em S |
| 5 | O modelo funciona de verdade? | Ajuste a dados de levedura (Carlson, 1913) |
| 6 | Quanto se pode pescar? | Colheita, bifurcação e tomada de decisão |
| 7 | E quando não há fórmula? | Método de Euler e seus limites |
| 8 | Qual é o seu problema? | Formulação de um problema próprio |

Os outros dois têm três aulas e não dependem dele, então cabem na ordem da sua disciplina:

| Percurso | Aula | Pergunta | O que se constrói |
| --- | --- | --- | --- |
| Decaimento | 1 | Quanto césio ainda resta? | Equação do decaimento, a partir de um jogo de dados |
| | 2 | O que é meia-vida? | Separação de variáveis |
| | 3 | Que idade tem este carvão? | Datação por carbono-14, com margem de erro |
| Massa e mola | 1 | Como pesar quem flutua? | Equação de segunda ordem, com as leis de Hooke e de Newton |
| | 2 | Como um tempo revela uma massa? | Solução por tentativa, período e frequência |
| | 3 | Por que o carro não pode balançar? | Equação característica e amortecimento |

### Acompanhar a turma

Em cada percurso, o professor recebe um roteiro por aula, abre uma de cada vez e vê as previsões sobrepostas, os erros mais comuns e as respostas abertas, com espaço para devolutivas. Os nomes ficam ocultos por padrão, para projetar e discutir.

![Painel com o progresso e as previsões da turma](docs/images/turma.png)

### Tirar dúvidas

Cada aluno tem uma conversa particular com o professor, com fórmulas formatadas. O professor vê primeiro quem espera resposta há mais tempo.

### Criar exercícios

O professor escreve o enunciado em um editor visual, com negrito, listas e fórmulas já formatadas, e a turma vê exatamente o mesmo.

### Explorar no Estúdio

Solução exata, Euler e RK4 lado a lado, com erro numérico, linha de fase e campo de direções atualizados ao mover os controles. Se uma população chega a zero, o gráfico mostra a partir de onde o modelo deixa de valer. Aceita equações de primeira e de segunda ordem, escritas como em aula, `m x'' + b x' + k x = 0`, e sistemas de duas equações, com o plano de fase e o tipo de cada equilíbrio. Exporta em PDF e PNG.

O aluno monta a resolução sem escrever código: digita as contas em um editor visual ou as escreve à mão na tela. A solução final é testada na equação e desenhada junto da curva exata, com a explicação do que não bate.

![Estúdio com o modelo de capacidade sazonal](docs/images/estudio.png)

Para calor em uma barra e corda vibrante, há uma tela própria, animada, com a série de Fourier e as diferenças finitas lado a lado. A figura que se salva ou exporta sobrepõe o início e três instantes.

![Temperatura ao longo de uma barra que esfria pelas pontas](docs/images/calor.png)

### Recortar uma equação de um PDF ou foto

Selecione a fórmula, confira a leitura e ganhe um gráfico interativo, ancorado no ponto da página de onde ela saiu.

![Documento aberto, com o gráfico da equação recortada ao lado](docs/images/recorte.png)

Há ainda mural da turma, biblioteca de gráficos e cadastro de alunos por matrícula.

## Como rodar

Você precisa de Python 3.12, Node.js 22 ou mais novo e Docker.

```powershell
git clone https://github.com/Joloano/verhulst-lab.git
cd verhulst-lab
Copy-Item .env.example .env
docker compose up -d --wait db
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -e "./backend[dev]"
npm --prefix frontend ci
```

No Linux, macOS ou WSL, use `cp .env.example .env` e `source .venv/bin/activate`.

Crie as tabelas e a turma de demonstração, e inicie a API:

```powershell
cd backend
alembic upgrade head
python -m scripts.seed_demo
uvicorn app.main:app --reload
```

Em outro terminal, na raiz do projeto, inicie a interface e abra http://localhost:5173:

```powershell
npm --prefix frontend run dev
```

| Conta de demonstração | Usuário |
| --- | --- |
| Professora Helena | `1234567` |
| Ana | `20260001` |
| Bruno | `20260002` |

A senha é `DEMO_PASSWORD`, em [`seed_demo.py`](backend/scripts/seed_demo.py). O seed não roda em produção.

## Leitura de equações

Defina `OCR_PROVIDER` no `.env` e reinicie a API:

| Valor | Uso |
| --- | --- |
| `mock` (padrão) | Sem rede: devolve sempre a logística clássica, com aviso na tela. Recusado em produção. |
| `gemini` | Lê manuscritos, lousas e PDFs. Exige `GEMINI_API_KEY`. **O recorte é enviado ao Google.** |
| `local_onnx` | Roda em CPU, melhor para texto tipografado. Exige `pip install -e "./backend[local-ocr]"`. |

Crie a chave do Gemini no [Google AI Studio](https://aistudio.google.com/apikey). Antes de usá-la com uma turma:

- **Privacidade.** Com uma chave gratuita, o Google pode usar os recortes para melhorar os produtos dele, inclusive com leitura por pessoas, e pede que não se envie dado pessoal. Os [termos](https://ai.google.dev/gemini-api/terms) dizem que isso não vale para o serviço pago.
- **Limites.** Em dezembro de 2026, a chave gratuita aceitava 15 leituras por minuto e algumas centenas por dia, somando todo o sistema. Com um modelo maior, como o `gemini-flash-latest`, eram 20 por dia. Para trocar, use `GEMINI_MODEL`.
- **Confira a leitura.** Em um teste com 177 imagens, todas as equações impressas saíram certas, e das escritas à mão, sete em cada dez. O erro comum é trocar letras parecidas, como `x` e `X`.

Na lista de exemplo, o leitor local levou cerca de 0,7 s por equação, com 350 MB de memória, em um notebook. Ele erra alguns símbolos, como o "1" em itálico, que vira "I": confira a leitura no campo antes de salvar. O primeiro uso baixa 180 MB de modelos; em produção, eles já vêm na imagem se `BACKEND_EXTRAS=s3,local-ocr`.

## Em produção

```powershell
Copy-Item .env.prod.example .env.prod
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

O servidor precisa de 2 GB de memória. Com o leitor local de equações, use 3 GB e `API_MEMORY=1536m`. Cada contêiner tem um limite, para nenhum deles derrubar os outros; se a API reiniciar sozinha, aumente o dela.

Preencha o `.env.prod` antes do segundo comando. O sistema fica em `127.0.0.1:8080`, e um proxy com HTTPS deve publicá-lo. A API se recusa a iniciar com segredos padrão, sem código de cadastro de professor ou com OCR simulado.

O proxy precisa informar em `X-Forwarded-For` o IP de quem acessa, que os limites de tentativas usam. Caddy, Traefik e Apache já fazem isso; no nginx, inclua `proxy_set_header X-Forwarded-For $remote_addr;`. Para conferir, entre no sistema e veja se o `ip` do evento `login` é o seu:

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod logs api
```

### Cópias de segurança

As contas, as soluções e os anexos ficam em volumes do Docker. Para copiar tudo, com o sistema no ar:

```powershell
python scripts/backup.py
```

Cada cópia é um `.zip` completo em `backups/`, com a data e a versão do sistema no nome. Ficam as 14 mais recentes, ou quantas você pedir com `--keep`. O script precisa só do Python 3.9 ou mais novo, sem pacotes; no Linux, o comando costuma ser `python3`.

Agende-a para todo dia. No Linux, use `crontab -e`; no Windows, o Agendador de Tarefas:

```text
15 3 * * * cd /opt/verhulst-lab && python3 scripts/backup.py && rclone copy backups remoto:verhulst
```

O [rclone](https://rclone.org) **leva a cópia para fora do servidor**, ao Google Drive, ao OneDrive ou a um bucket. Sem isso, ela se perde junto com ele. As cópias têm dados pessoais dos alunos: use um destino cifrado (`rclone crypt`), limite quem tem acesso e apague as antigas. O `.env.prod` não vai na cópia; guarde-o em um gerenciador de senhas.

Para restaurar em uma máquina nova, instale o Docker, clone o repositório, crie o `.env.prod` e rode:

```powershell
python scripts/restore.py CAMINHO/DA/COPIA.zip
```

O script confere a cópia, monta as imagens, carrega os dados e inicia o sistema. Todos precisam entrar de novo. De vez em quando, confira a data da última cópia e ensaie a restauração em outra máquina: é a única prova de que ela serve.

### Atualizar

```powershell
python scripts/update.py
```

O script copia os dados, baixa a nova versão, monta as imagens e muda o banco. Só então troca o sistema, que para por alguns segundos. Se algo falhar antes da troca, a versão atual continua no ar. No fim, ele mostra os comandos para voltar à anterior, caso um problema só apareça depois.

Não atualize só com `git pull` e `docker compose up`: o sistema sairia do ar se a mudança no banco falhasse, e não haveria uma cópia recente dos dados.

As imagens antigas continuam no disco. De vez em quando, apague-as com `docker image prune`.

### Arquivos em S3

Por padrão, os anexos ficam em um volume do Docker. Para usar AWS S3, Cloudflare R2 ou MinIO, defina `STORAGE_BACKEND=s3` e os campos `S3_*`. O bucket deve ser privado, e a chave precisa só das permissões de [`deploy/s3-policy.json`](deploy/s3-policy.json), com o nome do seu bucket.

Com S3, `backup.py` copia só o banco, e os arquivos precisam de proteção no próprio bucket, por mais tempo do que você guarda as cópias. Na AWS, ligue o versionamento, com uma regra que apague as versões antigas depois de 30 dias. O R2 não guarda versões: copie o bucket para outro todo dia, com `rclone copy`. Para restaurar, aponte o `.env.prod` para o mesmo bucket.

Para testar com um MinIO local, que já cria o bucket:

```powershell
docker compose --profile s3 up -d
```

### E-mail

Com `EMAIL_BACKEND=smtp`, `PUBLIC_URL` e os campos `SMTP_*`, o sistema envia:

- o link de recuperação de senha;
- aos alunos, avisos de rodada nova, da véspera de um prazo, de dúvida respondida e de devolutiva no caderno. Cada um escolhe quais quer em **Conta > Avisos**, e nenhum traz o conteúdo das mensagens. `TIMEZONE` define o fuso das datas.

Os avisos saem a cada cinco minutos, um e-mail por aluno: confira o limite diário do seu provedor. Uma rodada em uma turma de 40 alunos são 40 mensagens.

Sem e-mail na conta, ou com o envio desligado, a senha é recuperada por um link gerado por quem administra o servidor, que também usa `PUBLIC_URL`:

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api python -m app.recovery_link MATRICULA
```

Em desenvolvimento, as mensagens são gravadas em `storage/emails`, sem envio.

### Acompanhar o sistema

O endereço `/health` responde 200 só quando a API e o banco funcionam. Cadastre-o em um monitor externo, como `https://verhulst.escola.br/health`, para receber um aviso se o sistema sair do ar. No servidor, `ps` mostra o mesmo por contêiner:

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
docker compose -f docker-compose.prod.yml --env-file .env.prod logs --timestamps --since 24h api
```

Os registros da API têm só os erros e os eventos de segurança, com um identificador no lugar do nome:

| Evento | O que indica |
| --- | --- |
| `login.failed` | Senha errada ou conta que não existe. Muitos seguidos do mesmo `ip` podem ser alguém tentando adivinhar. |
| `session.reuse_detected` | Um token de sessão copiado foi usado. A sessão foi encerrada. |
| `password_reset.issued_by_admin` | Alguém com acesso ao servidor gerou um link de recuperação. |
| `password_reset.send_failed`, `notice.send_failed` | O e-mail não saiu. Confira os campos `SMTP_*`. Os avisos são tentados de novo sozinhos. |
| `notice.refused` | O endereço de quem receberia um aviso não existe ou recusa mensagens. |
| `submission.deleted` | Um envio foi excluído: `user_id` é de quem excluiu, e `author_id`, de quem enviou. |
| `classroom.deleted` | Uma turma foi excluída, com tudo o que havia nela. |
| `storage.delete_failed` | Um arquivo excluído ficou no servidor. Apague-o pela `key`. |
| `database.unavailable` | O banco não respondeu. Veja os registros do serviço `db`. |

Para saber de quem é um `user_id`:

```powershell
docker compose -f docker-compose.prod.yml --env-file .env.prod exec db psql -U verhulst -c "SELECT name, registration FROM users WHERE id = 'COLE-O-ID'"
```

Os acessos ficam nos registros do serviço `web`, sem o texto das buscas. Cada serviço guarda até 50 MB e descarta o mais antigo; para mudar, ajuste `x-logging` no `docker-compose.prod.yml`.

## Segurança

- Sessão em cookie HttpOnly, com rotação e encerramento se um token copiado for usado.
- Senhas com Argon2, limites de tentativas e cadastro de professor mediante código da escola.
- Acesso conferido por turma em cada rota; o professor só altera contas que ele criou.
- Fórmulas interpretadas por um parser próprio com lista de permissões, sem `eval`.
- Fotos perdem os metadados, inclusive a localização, ao serem enviadas.
- CSP restrita, contêineres sem privilégios e banco sem porta exposta.

Encontrou uma falha? Veja o [`SECURITY.md`](SECURITY.md).

## Arquitetura

```mermaid
flowchart LR
  A[Navegador<br/>React e TypeScript] -->|/api| B[API<br/>FastAPI]
  A --- C[Motor numérico<br/>Euler, RK4, fase]
  B --> D[(PostgreSQL)]
  B --> E[Arquivos<br/>disco ou S3]
  B --> F[Parser<br/>LaTeX e SymPy]
  B -.->|opcional| G[OCR<br/>Gemini ou ONNX]
```

Os gráficos são calculados no navegador, então mover um controle não gera requisições. O servidor interpreta o LaTeX e, quando existe, encontra a solução exata.

```text
backend/    API, regras de negócio, migrações e testes
frontend/   interface, motor numérico, aulas e testes E2E
deploy/     imagens e nginx de produção
docs/       base de conhecimento, decisões e imagens
scripts/    verificação do projeto; cópia, restauração e atualização em produção
```

## Testes

```powershell
python scripts/verify_harness.py --e2e
```

O comando roda lint, tipos, testes do backend e do frontend, build e os fluxos completos no Chrome. A matemática das aulas é conferida pelo mesmo motor que desenha os gráficos. Os testes criam os próprios bancos, sem tocar no de desenvolvimento.

Para testar as imagens de produção, com o Docker aberto:

```powershell
python scripts/test_production.py
```

Ele monta as imagens, sobe um sistema à parte e confere as migrações, a página, a API e o envio de um PDF. Depois copia os dados, restaura-os em um sistema limpo e ensaia uma atualização com defeito. No fim, remove tudo.

## Documentação

- [Base de conhecimento](docs/knowledge/): matemática, API, interface e aulas.
- [Fases e decisões](docs/harness/PROGRESS.md): o que foi feito, os desvios e o que falta verificar.
- [`AGENTS.md`](AGENTS.md): regras para quem contribui, inclusive agentes de IA.

## Licença

[MIT](LICENSE). Use, adapte e compartilhe, mantendo o aviso de autoria.

Os PDFs exportados levam as fontes [Arimo](https://github.com/googlefonts/arimo) e [DejaVu Sans](https://dejavu-fonts.github.io), que têm licenças livres próprias.
