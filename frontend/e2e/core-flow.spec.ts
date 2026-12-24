import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";

const SHEET = fileURLToPath(new URL("./fixtures/lista-1.pdf", import.meta.url));
const OCR_READING = String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)-h`;
/** Onde `scripts.e2e_server` grava os e-mails. */
const OUTBOX = join(tmpdir(), "verhulst-e2e-emails");
const PASSWORD = "senha-de-teste";

test.describe.configure({ mode: "serial" });

let professorContext: BrowserContext;
let studentContext: BrowserContext;
let professor: Page;
let student: Page;
let inviteCode: string;
/** Recursos que a política de segurança barrou durante os fluxos. */
const violations: string[] = [];

test.beforeAll(async ({ browser }) => {
  professorContext = await browser.newContext();
  studentContext = await browser.newContext();
  professor = await professorContext.newPage();
  student = await studentContext.newPage();
  for (const page of [professor, student]) {
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) violations.push(message.text());
    });
  }
});

test.afterAll(async () => {
  await professorContext.close();
  await studentContext.close();
});

async function register(page: Page, name: string, role: string, number: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Criar conta" }).click();
  await page.getByRole("radio", { name: role }).check();
  await page.getByLabel("Nome").fill(name);
  await page.getByLabel(role === "Sou professor" ? "SIAPE" : "Matrícula").fill(number);
  await page.getByLabel("E-mail").fill(`${name.toLowerCase()}@example.com`);
  await page.getByLabel("Senha").fill(PASSWORD);
  await page.getByRole("button", { name: "Criar conta" }).click();
}

async function signIn(page: Page, login: string, password: string) {
  await page.getByLabel("SIAPE ou matrícula").fill(login);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

/** Mensagens que o servidor de teste gravou em vez de enviar. */
const emails = () =>
  readdirSync(OUTBOX, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((file) => readFileSync(join(OUTBOX, file.name), "utf8"));

/** O editor de contas recebe o teclado alguns milissegundos depois de ganhar o foco. */
async function expectTyping(field: Locator) {
  await expect
    .poll(() => field.evaluate((element) => element.shadowRoot?.activeElement != null))
    .toBe(true);
}

/** Uma página em branco também seria um canvas visível: confere se há algo desenhado nele. */
async function expectDrawn(canvas: Locator) {
  await expect
    .poll(() =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const { width, height } = element;
        const pixels = element.getContext("2d")?.getImageData(0, 0, width, height).data ?? [];
        return new Set(pixels).size;
      }),
    )
    .toBeGreaterThan(10);
}

/** Digita em um campo de conta que já tem o foco. Setas saem de frações e expoentes. */
async function typeMath(page: Page, field: Locator, ...keys: string[]) {
  await expectTyping(field);
  for (const key of keys) {
    if (key.startsWith("Arrow")) await page.keyboard.press(key);
    else await page.keyboard.type(key, { delay: 20 });
  }
}

async function expectAccessible(page: Page) {
  // No meio de uma transição de cor, como a de um botão que se habilita, o contraste não vale.
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map(({ finished }) => finished),
    ),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

test("professor entra, cria a turma e publica um exercício com PDF", async () => {
  await register(professor, "Helena", "Sou professor", "1234567");
  // Sai e entra de novo, para cobrir também o login.
  await professor.getByRole("button", { name: "Sair" }).click();
  await signIn(professor, "1234567", PASSWORD);

  await professor.getByRole("button", { name: "Criar turma" }).click();
  const dialog = professor.getByRole("dialog");
  await dialog.getByLabel("Nome da turma").fill("EDO I");
  await dialog.getByRole("button", { name: "Criar turma" }).click();
  const code = professor.getByRole("button", { name: /Copiar código da turma/ });
  inviteCode = (await code.innerText()).trim();
  expect(inviteCode).toMatch(/^EDO-[2-9A-Z]{4}$/);

  await professor.getByRole("tab", { name: "Mural" }).click();
  await professor.getByRole("button", { name: "Novo exercício" }).click();
  await dialog.getByRole("textbox", { name: "Título" }).fill("Lista 1");
  // O professor escreve em um editor visual, sem código.
  const statement = dialog.getByRole("textbox", { name: "Enunciado" });
  await statement.click();
  await professor.keyboard.type("Resolva ");
  await dialog.getByRole("button", { name: "Negrito" }).click();
  await professor.keyboard.type("sem calculadora");
  await dialog.getByRole("button", { name: "Negrito" }).click();
  await professor.keyboard.type(" para ");
  await dialog.getByRole("button", { name: "Inserir conta" }).click();
  const formula = dialog.getByRole("group", { name: "Nova conta" }).locator("math-field");
  await expectTyping(formula);
  await professor.keyboard.type("K=100");
  await expectAccessible(professor);
  await dialog.getByRole("button", { name: "Colocar no texto" }).click();
  await expect(statement.getByRole("img", { name: "K igual a 100" })).toBeVisible();
  await expect(statement.locator("strong")).toHaveText("sem calculadora");
  await professor.keyboard.type(". A multa vai de R$ 5 a R$ 10.");
  await dialog.getByLabel("Anexo (opcional)").setInputFiles(SHEET);
  await dialog.getByRole("button", { name: "Publicar exercício" }).click();
  await expect(professor.getByText("lista-1.pdf")).toBeVisible();
  // A turma vê o mesmo que ele montou.
  const published = professor.getByRole("article");
  await expect(published.locator("strong")).toHaveText("sem calculadora");
  await expect(published.getByRole("img", { name: "K igual a 100" })).toBeVisible();
  await expect(published).toContainText("A multa vai de R$ 5 a R$ 10.");
  await expectAccessible(professor);
});

test("aluno recorta a equação, corrige, salva e reencontra o pino", async () => {
  await register(student, "Ana", "Sou estudante", "20260001");
  await student.getByRole("button", { name: "Entrar com código" }).click();
  await student.getByLabel(/Código de convite/).fill(inviteCode.toLowerCase());
  await student.getByRole("button", { name: "Entrar na turma" }).click();
  await student.getByRole("tab", { name: "Mural" }).click();

  const openSheet = async () => {
    await student.getByRole("button", { name: /Lista 1.*Exercício/ }).click();
    await student.getByRole("button", { name: "Abrir e recortar equação" }).click();
    await expect(student.getByRole("button", { name: /Recortar equação/ })).toBeEnabled();
  };
  await openSheet();

  // O servidor de teste devolve a leitura pedida neste cabeçalho.
  await student.route("**/api/v1/ocr/equation", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-latex": OCR_READING } }),
  );
  await student.keyboard.press("s");
  const overlay = student.getByTestId("crop-overlay");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("A página do PDF não apareceu");
  const corner = (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const;
  await student.mouse.move(...corner(0.13, 0.17));
  await student.mouse.down();
  await student.mouse.move(...corner(0.47, 0.245), { steps: 5 });
  await student.mouse.up();

  // A leitura trouxe um "- h" que não existe no recorte: o aluno o apaga.
  const drawer = student.getByRole("complementary", { name: "Equação recortada" });
  await expect(drawer.getByAltText("Recorte da equação")).toBeVisible();
  await expect(drawer.getByRole("slider", { name: "h" })).toBeVisible();
  const field = drawer.locator("math-field");
  await field.click();
  await expectTyping(field);
  await student.keyboard.press("End");
  await student.keyboard.press("Backspace");
  await student.keyboard.press("Backspace");
  await expect(drawer.getByRole("slider", { name: "h" })).toHaveCount(0);
  await expect(drawer.getByRole("row", { name: /Inflexão P = 50, dP\/dt = 12,5/ })).toBeVisible();
  await expect(drawer.locator(".main-svg").first()).toBeVisible();

  await drawer.getByLabel("Nome do gráfico").fill("Questão 1");
  await drawer.getByRole("button", { name: "Salvar gráfico" }).click();
  const pin = student.getByRole("button", { name: "Abrir gráfico: Questão 1" });
  await expect(pin).toBeVisible();

  await student.reload();
  await openSheet();
  await expect(pin).toBeVisible();
  const pinBox = await pin.boundingBox();
  const pageBox = await student.getByRole("dialog").locator("canvas").first().boundingBox();
  if (!pinBox || !pageBox) throw new Error("O pino não apareceu na página");
  expect((pinBox.x + pinBox.width / 2 - pageBox.x) / pageBox.width).toBeCloseTo(0.47, 1);
  expect((pinBox.y + pinBox.height / 2 - pageBox.y) / pageBox.height).toBeCloseTo(0.17, 1);
  await pin.click();
  const saved = student.getByRole("complementary", { name: "Questão 1" });
  await expect(saved.getByRole("row", { name: /P = 100 \(estável\)/ })).toBeVisible();
  await expectAccessible(student);

  await student.keyboard.press("Escape");
  await expect(saved).toHaveCount(0);
  await student.keyboard.press("Escape");
  await expect(student.getByRole("dialog")).toHaveCount(0);
});

test("aluno resolve no Estúdio, publica em PDF e o professor vê no mural", async () => {
  await student.getByRole("button", { name: "Resolver no Estúdio" }).click();
  await student.getByLabel("Modelo").selectOption({ label: "Logística clássica" });
  await expect(student.getByRole("slider", { name: "K" })).toBeVisible();
  await student.getByRole("button", { name: "Explicar" }).click();
  await student.getByRole("textbox", { name: "Passo 1, explicação" }).fill("Separei as variáveis.");

  // O passo seguinte é escrito à mão; o servidor de teste devolve a leitura deste cabeçalho.
  const reading = String.raw`P(t)=\frac{K}{1+9e^{-rt}}`;
  await student.unroute("**/api/v1/ocr/equation");
  await student.route("**/api/v1/ocr/equation", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-mock-latex": reading } }),
  );
  await student.getByRole("button", { name: "Escrever conta à mão" }).click();
  const pad = await student.getByRole("img", { name: /escrever a conta à mão/ }).boundingBox();
  if (!pad) throw new Error("A área de escrita não apareceu");
  await student.mouse.move(pad.x + 80, pad.y + 60);
  await student.mouse.down();
  await student.mouse.move(pad.x + 160, pad.y + 140, { steps: 6 });
  await student.mouse.up();
  await student.getByRole("button", { name: "Ler o que escrevi" }).click();
  await expect(student.getByRole("button", { name: "Usar esta conta" })).toBeEnabled();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Usar esta conta" }).click();
  await student.getByRole("button", { name: "Conferir passo 2" }).click();
  await expect(student.getByText("Solução correta")).toBeVisible();
  await expect(student.getByText("Sua solução", { exact: true })).toBeVisible();

  await student.getByRole("slider", { name: "r" }).fill("0.8");
  await expect(student.getByText("Solução correta")).toBeVisible();

  // Uma integral que esquece o freio da logística: a conferência aponta o passo.
  await student.getByRole("button", { name: "Digitar conta" }).click();
  const integral = student.locator('math-field[aria-label="Passo 3, conta"]');
  await typeMath(student, integral, "int", "dP/P", "ArrowRight", "=rt+C");
  await student.getByRole("button", { name: "Conferir todos os passos" }).click();
  await expect(student.getByText("O passo 3 é o primeiro que deixa de valer.")).toBeVisible();
  await expect(student.getByText(/o lado esquerdo varia .* por unidade de t/)).toBeVisible();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Remover passo 3" }).click();

  await student.getByRole("button", { name: "Publicar no mural" }).click();
  const dialog = student.getByRole("dialog");
  await dialog.getByLabel("Título").fill("Solução da Ana");
  await dialog.getByRole("radio", { name: "PDF" }).check();
  await dialog.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(student.getByRole("button", { name: /Solução da Ana/ })).toBeVisible();

  await professor.reload();
  await professor.getByRole("button", { name: /Solução da Ana.*Solução em PDF de Ana/ }).click();
  await expect(professor.getByText("solucao-da-ana.pdf")).toBeVisible();
  await professor.getByRole("button", { name: "Abrir e recortar equação" }).click();
  await expect(professor.getByRole("dialog").locator("canvas").first()).toBeVisible();
  await professor.getByRole("button", { name: "Fechar documento" }).click();

  await professor.getByRole("button", { name: "Abrir no Estúdio" }).click();
  await expect(professor.getByRole("slider", { name: "r" })).toHaveValue("0.8");

  await professor.getByRole("tab", { name: /Gráficos$/ }).click();
  await expect(professor.getByRole("heading", { name: "Questão 1" })).toBeVisible();
  await expectAccessible(professor);
});

test("contas digitadas no teclado chegam formatadas à turma", async () => {
  await student.getByRole("tab", { name: "Estúdio" }).click();
  const typed = [
    { keys: ["dP/dt", "ArrowRight", "=rP"], spoken: "derivada de P em relação a t igual a r P" },
    { keys: ["x''=-4x"], spoken: "x duas linhas igual a menos 4 x" },
    { keys: ["y=2ee^t"], spoken: "y igual a 2 vezes e elevado a t" },
    { keys: ["v=gt"], spoken: "v igual a g t" },
    { keys: ["x=2sen 3t+tg t"], spoken: "x igual a 2 vezes seno de 3 t mais tangente de t" },
  ];
  for (const [i, { keys }] of typed.entries()) {
    await student.getByRole("button", { name: "Digitar conta" }).click();
    await typeMath(student, student.locator(`math-field[aria-label="Passo ${i + 1}, conta"]`), ...keys);
  }
  // A equação do pêndulo, como se escreve em aula: só `g` é parâmetro.
  const equation = student.locator('math-field[aria-label="Equação"]');
  await equation.click();
  await expectTyping(equation);
  await student.keyboard.press("Control+a");
  await student.keyboard.type("u''=-gsen u", { delay: 20 });
  await expect(student.getByRole("slider", { name: "g", exact: true })).toBeVisible();
  await expect(student.getByRole("slider", { name: "s", exact: true })).toHaveCount(0);
  // O circuito, na forma da aula: a tela mostra a passagem, e Conferir aceita as duas.
  await equation.click();
  await student.keyboard.press("Control+a");
  await typeMath(student, equation, "LdI/dt", "ArrowRight", "+RI=E");
  await expect(student.getByText(/Com a derivada isolada/)).toBeVisible();
  // O campo diz a conta e por onde o cursor passa, em português.
  const heard = "Equação: L vezes derivada de I em relação a t mais R I igual a E";
  await expect(student.getByRole("textbox", { name: heard })).toHaveCount(1);
  await student.keyboard.press("ArrowLeft");
  await expect(equation.locator('[role="status"]')).toHaveText("igual a");
  await expect(student.getByText("indutância")).toBeVisible();
  await expect(student.getByRole("row", { name: /Erro do RK4/ })).toBeVisible();
  await expectAccessible(student);

  await student.getByRole("button", { name: "Publicar no mural" }).click();
  const dialog = student.getByRole("dialog");
  await dialog.getByLabel("Título").fill("Contas no teclado");
  await dialog.getByRole("button", { name: "Publicar", exact: true }).click();

  await professor.reload();
  await professor.getByRole("tab", { name: "Mural" }).click();
  await professor.getByRole("button", { name: /Contas no teclado/ }).click();
  const article = professor.getByRole("article");
  for (const { spoken } of typed) {
    await expect(article.getByRole("img", { name: spoken, exact: true })).toBeVisible();
  }
  await article.getByRole("button", { name: "Apresentar" }).click();
  const show = professor.getByRole("dialog");
  await expect(show.getByRole("heading", { name: "A teoria" })).toBeVisible();
  for (const { spoken } of typed) {
    await professor.keyboard.press("ArrowRight");
    await expect(show.getByRole("img", { name: spoken, exact: true })).toBeVisible();
  }
  await professor.keyboard.press("Escape");
  await expect(show).toHaveCount(0);
});

test("aluno estuda um sistema, do aviso da letra fixa ao plano de fase", async () => {
  await student.getByRole("tab", { name: "Estúdio" }).click();
  const equation = student.locator('math-field[aria-label="Equação"]');
  await equation.click();
  await expectTyping(equation);
  await student.keyboard.press("Control+a");
  await typeMath(student, equation, "dx/dt", "ArrowRight", "=ax-bxy");
  // Só com a primeira, y seria um número fixo, e o gráfico não teria predadores.
  await expect(student.getByText(/^y foi lida como um número fixo/)).toBeVisible();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Escrever a equação de y" }).click();
  const second = student.locator('math-field[aria-label="Segunda equação"]');
  await typeMath(student, second, "-cy+kxy");
  await expect(student.getByRole("slider", { name: "y0" })).toBeVisible();
  await expect(student.getByRole("tab", { name: "Evolução x(t) e y(t)" })).toBeVisible();

  await student.getByRole("tab", { name: "Plano de Fase" }).click();
  const rest = /Equilíbrios no gráfico \(x, y\) = \(0; 0\), sela; \(x, y\) = \(1; 0,3\), centro/;
  await expect(student.getByRole("row", { name: rest })).toBeVisible();
  await expect(student.locator(".annotation-text").filter({ hasText: "centro" })).toBeVisible();
  // Durante o arraste, o desenho leve; ao soltar, o definitivo, com o equilíbrio no novo lugar.
  await student.getByRole("slider", { name: "c", exact: true }).fill("0.5");
  await expect(student.getByRole("row", { name: /\(0,5; 0,3\), centro/ })).toBeVisible();

  await student.getByRole("button", { name: "Digitar conta" }).click();
  const step = student.locator('math-field[aria-label="Passo 1, conta"]');
  await typeMath(student, step, "a ln y-by+c ln x-kx=C");
  await student.getByRole("button", { name: "Conferir passo 1" }).click();
  await expect(student.getByText("Passo 1: Confere", { exact: true })).toBeVisible();
  await expect(student.getByRole("tab", { name: "Plano de Fase" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expectAccessible(student);

  await student.getByRole("button", { name: "Publicar no mural" }).click();
  const dialog = student.getByRole("dialog");
  await dialog.getByLabel("Título").fill("Presas e predadores");
  await dialog.getByRole("button", { name: "Publicar", exact: true }).click();
  await professor.reload();
  await professor.getByRole("tab", { name: "Mural" }).click();
  await professor.getByRole("button", { name: /Presas e predadores/ }).click();
  await professor.getByRole("button", { name: "Abrir no Estúdio" }).click();
  await expect(professor.getByRole("slider", { name: "c", exact: true })).toHaveValue("0.5");
  await expect(professor.getByRole("row", { name: /\(0,5; 0,3\), centro/ })).toBeVisible();
});

test("professor cadastra um aluno, que entra com a matrícula e troca a senha", async ({
  browser,
}) => {
  await professor.getByRole("tab", { name: "Turma", exact: true }).click();
  await expect(professor.getByRole("button", { name: "Novo aluno" })).toBeVisible();
  // Ana se cadastrou sozinha: o professor não altera a conta dela.
  const ana = professor.getByRole("listitem").filter({ hasText: "Ana" });
  await expect(ana).toContainText("Conta criada pelo aluno");
  await expect(ana.getByRole("button", { name: "Editar Ana" })).toHaveCount(0);

  await professor.getByRole("button", { name: "Novo aluno" }).click();
  const dialog = professor.getByRole("dialog");
  await dialog.getByLabel("Nome").fill("Davi Souza");
  await dialog.getByLabel("Matrícula").fill("20260002");
  await dialog.getByRole("button", { name: "Cadastrar aluno" }).click();
  const password = await dialog.getByText(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/).innerText();
  await dialog.getByRole("button", { name: "Concluir" }).click();
  const davi = professor.getByRole("listitem").filter({ hasText: "Davi Souza" });
  await expect(davi).toContainText("Aguardando primeiro acesso");
  await expectAccessible(professor);

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await signIn(page, "20260002", password);
  await page.getByLabel("Senha provisória").fill(password);
  await page.getByLabel("Nova senha").fill("senha-do-davi");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await page.getByRole("tab", { name: "Mural" }).click();
  await expect(page.getByRole("button", { name: /Lista 1.*Exercício/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Turma", exact: true })).toHaveCount(0);

  await professor.getByRole("button", { name: "Editar Davi Souza" }).click();
  await dialog.getByLabel("Nome").fill("Davi S. Lima");
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await professor.getByRole("button", { name: "Remover Davi S. Lima" }).click();
  await dialog.getByRole("button", { name: "Remover aluno" }).click();
  await expect(professor.getByText("Aluno e conta removidos.")).toBeVisible();

  await page.reload();
  await signIn(page, "20260002", "senha-do-davi");
  await expect(page.getByText("Usuário ou senha incorretos.")).toBeVisible();
  await context.close();
});

test("professor atualiza o próprio SIAPE e entra com o novo", async () => {
  await professor.getByRole("button", { name: "Minha conta" }).click();
  const dialog = professor.getByRole("dialog");
  await dialog.getByLabel("SIAPE").fill("7654321");
  await dialog.getByLabel("Senha atual").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(professor.getByText("Dados atualizados.")).toBeVisible();
  await professor.getByRole("button", { name: "Sair" }).click();
  await signIn(professor, "7654321", PASSWORD);
  await expect(professor.getByRole("tab", { name: "Turma", exact: true })).toBeVisible();
});

test("professor esquece a senha e escolhe outra pelo link do e-mail", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Esqueci minha senha" }).click();
  await page.getByLabel("SIAPE ou matrícula").fill("7654321");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByRole("heading", { name: "Confira seu e-mail" })).toBeVisible();

  const links = () => emails().flatMap((text) => /http\S+#redefinir=\S+/.exec(text) ?? []);
  // O envio acontece depois da resposta.
  await expect.poll(() => links().length).toBe(1);
  await page.goto(links()[0] ?? "");
  await expect(page).not.toHaveURL(/redefinir/);
  await page.getByLabel("Nova senha").fill("outra-senha-boa");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.getByText("Senha trocada. Entre com a nova.")).toBeVisible();
  await context.close();

  await professor.reload();
  await signIn(professor, "7654321", "outra-senha-boa");
  await expect(professor.getByRole("tab", { name: "Turma", exact: true })).toBeVisible();
});

test("aluno aprende com o erro na aula, e o professor vê o que a turma pensou", async () => {
  await student.getByRole("tab", { name: "Aulas" }).click();
  await student.getByRole("button", { name: "Começar a aula 1" }).click();
  const area = student.getByRole("img", { name: /desenhar a sua previsão/ });
  await area.scrollIntoViewIfNeeded();
  const box = await area.boundingBox();
  if (!box) throw new Error("A área de desenho não apareceu");
  await student.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.8);
  await student.mouse.down();
  await student.mouse.move(box.x + box.width * 0.96, box.y + box.height * 0.2, { steps: 12 });
  await student.mouse.up();
  await student.getByRole("button", { name: "Guardar previsão" }).click();
  await student.getByRole("button", { name: "Continuar", exact: true }).click();

  const second = student.getByRole("region", { name: /Etapa 2/ });
  await second.getByRole("textbox").fill("0,5");
  await second.getByRole("button", { name: "Conferir" }).click();
  await expect(second.getByText("E os 10 mil juntos?")).toBeVisible();
  await second.getByRole("textbox").fill("5");
  await second.getByRole("button", { name: "Conferir" }).click();
  await expect(second.getByLabel("Concluída")).toBeVisible();
  // Só a área da aula rola; a página, com a barra do topo, fica parada.
  const overflow = await student.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(overflow).toBe(0);
  await expectAccessible(student);

  await student.reload();
  await expect(student.getByText("2 de 6 etapas")).toBeVisible();
  await expect(student.getByText("O professor ainda não abriu").first()).toBeVisible();

  await professor.getByRole("tab", { name: "Aulas" }).click();
  await professor.getByRole("button", { name: "Ver como a turma está pensando" }).click();
  await expect(professor.getByText("Respostas erradas mais comuns")).toBeVisible();
  await expect(professor.getByRole("img", { name: "Previsões da turma: 1" })).toBeVisible();
  await expectAccessible(professor);
  await professor.getByRole("button", { name: "Todas as aulas" }).click();
  await professor.getByRole("button", { name: "Preparar aula 2" }).click();
  await expect(professor.getByRole("region", { name: "Roteiro do professor" })).toBeVisible();
  await expectAccessible(professor);
});

test("o professor abre outro percurso, e o aluno chega à equação pelos dados", async () => {
  await professor.getByRole("button", { name: "Todas as aulas" }).click();
  await professor.getByRole("tab", { name: "Decaimento (fechado)" }).click();
  await professor.getByRole("button", { name: "Abrir para a turma" }).click();
  await expect(professor.getByRole("tab", { name: "Decaimento", exact: true })).toBeVisible();

  await student.reload();
  await student.getByRole("tab", { name: "Decaimento", exact: true }).click();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Começar a aula 1" }).click();
  await student.getByText("Prefiro escolher uma forma pronta").click();
  await student.getByRole("button", { name: "Cai no mesmo ritmo até acabar" }).click();
  await student.getByRole("button", { name: "Guardar previsão" }).click();
  await expect(student.getByText("Previsão guardada. Ela volta na aula 2.")).toBeVisible();
  await student.getByRole("button", { name: "Continuar", exact: true }).click();

  const done = student.getByRole("button", { name: "Terminei" });
  const roll = student.getByRole("button", { name: /^Lançar os \d+ dados$/ });
  // O acaso decide quantas vezes: em cem lançamentos, sempre termina.
  for (let i = 0; i < 100 && (await done.count()) === 0; i += 1) await roll.click();
  await expectAccessible(student);
  await done.click();
  await expect(student.getByText(/Em \d+ lançamentos, sobraram \d+/)).toBeVisible();
  for (const answer of ["2,3", "1,15"]) {
    await student.getByRole("button", { name: "Continuar", exact: true }).click();
    await student.getByRole("textbox", { name: /Sua resposta/ }).last().fill(answer);
    await student.getByRole("button", { name: "Conferir" }).click();
  }
  await student.getByRole("button", { name: "Continuar", exact: true }).click();
  const equation = student.locator('math-field[aria-label="Sua equação"]');
  await equation.click();
  await expectTyping(equation);
  await student.keyboard.press("End");
  await typeMath(student, equation, "kN");
  await student.getByRole("button", { name: "Conferir" }).click();
  await expect(student.getByText(/Com esse sinal, haveria cada vez/)).toBeVisible();
  await equation.click();
  await expectTyping(equation);
  await student.keyboard.press("Control+a");
  await typeMath(student, equation, "dN/dt", "ArrowRight", "=-kN");
  await student.getByRole("button", { name: "Conferir" }).click();
  const board = student.getByRole("complementary", { name: "No quadro" });
  await expect(board.getByRole("img", { name: "k igual a 0,023" })).toBeVisible();

  // O professor acompanha só este percurso.
  await professor.getByRole("button", { name: "Ver como a turma está pensando" }).click();
  await expect(professor.getByRole("img", { name: "Previsões da turma: 1" })).toBeVisible();
  await expect(professor.getByRole("img", { name: "Lançamentos da turma: 1" })).toBeVisible();
  await expect(professor.getByText("Respostas erradas mais comuns")).toBeVisible();
  await expectAccessible(professor);
});

test("aluno tira uma dúvida em particular, e o professor responde", async () => {
  await student.getByRole("tab", { name: "Mural" }).click();
  await student.getByRole("button", { name: /Lista 1.*Exercício/ }).click();
  await student.getByRole("button", { name: "Tirar dúvida" }).click();
  const question = student.getByRole("textbox", { name: "Mensagem" });
  await expect(question).toContainText("Sobre o exercício Lista 1:");
  await question.click();
  await student.keyboard.press("Control+End");
  await student.keyboard.type(" por que a curva para em K?");
  await student.getByRole("button", { name: "Enviar" }).click();
  const log = student.getByRole("log", { name: "Mensagens" });
  await expect(log).toContainText("por que a curva para em K?");
  await expectAccessible(student);

  await professor.reload();
  await professor.getByRole("tab", { name: "Dúvidas 1 nova" }).click();
  await professor.getByRole("button", { name: /^Ana.*Aguarda resposta.*1 nova/ }).click();
  await expect(professor.getByRole("log")).toContainText("por que a curva para em K?");
  await expect(professor.getByRole("tab", { name: "Dúvidas", exact: true })).toBeVisible();
  await professor.getByRole("textbox", { name: "Mensagem" }).click();
  await professor.keyboard.type("Porque ali a taxa se anula.");
  await professor.getByRole("button", { name: "Enviar" }).click();
  await expect(professor.getByRole("button", { name: /^Ana.*Respondida/ })).toBeVisible();
  await expectAccessible(professor);

  // A resposta chega sem recarregar a página.
  await expect(log).toContainText("Porque ali a taxa se anula.");
  await expect(log).toContainText("lida");

  // Ela prefere não receber e-mail sobre dúvidas.
  await student.getByRole("button", { name: "Minha conta" }).click();
  await student.getByRole("tab", { name: "Avisos" }).click();
  await student.getByRole("checkbox", { name: /Dúvida respondida/ }).uncheck();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Salvar avisos" }).click();
  await expect(student.getByText("Avisos atualizados.")).toBeVisible();
});

test("aluno estuda uma vibração de segunda ordem no plano de fase", async () => {
  await student.getByRole("tab", { name: "Estúdio" }).click();
  await student.getByLabel("Modelo").selectOption({ label: "Massa e mola, com atrito" });
  await expect(student.getByRole("row", { name: /Movimento subamortecido/ })).toBeVisible();
  await expect(student.getByText("velocidade inicial")).toBeVisible();
  await student.getByRole("slider", { name: "b" }).fill("0");
  await expect(student.getByRole("row", { name: /Movimento sem amortecimento/ })).toBeVisible();
  await student.getByRole("tab", { name: "Plano de Fase" }).click();
  await expect(student.getByRole("img", { name: "Plano de Fase" })).toBeVisible();
  await expect(student.getByRole("tab", { name: "Campo de Direções" })).toHaveCount(0);
  await expectAccessible(student);
});

test("aluno estuda o calor em uma barra e publica o estudo", async () => {
  await student.getByRole("tab", { name: "Estúdio" }).click();
  await student.getByLabel("Modelo").selectOption({ label: "Calor em uma barra" });
  const bar = student.getByRole("img", { name: "Temperatura ao longo da barra" });
  await expect(bar).toBeVisible();
  await student.getByRole("slider", { name: "Instante" }).fill("132.8");
  await expect(student.getByRole("row", { name: /u no meio, agora 50/ })).toBeVisible();
  await student.getByRole("slider", { name: "passo da malha" }).fill("0.6");
  await expect(student.getByText(/As diferenças finitas explodiram/)).toBeVisible();
  await expectAccessible(student);

  // A figura com os instantes sobrepostos vai para a biblioteca e reabre nesta tela.
  await student.getByRole("tab", { name: "Instantes sobrepostos" }).click();
  await expect(student.getByRole("img", { name: /em t = 25, 100, 400/ })).toBeVisible();
  await expect(student.locator(".main-svg").first()).toBeVisible();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Salvar gráfico" }).click();
  const naming = student.getByRole("dialog");
  await naming.getByLabel("Nome do gráfico").fill("Barra no gelo");
  await naming.getByRole("button", { name: "Salvar gráfico" }).click();
  await expect(student.getByText("Gráfico salvo na biblioteca da turma.")).toBeVisible();
  await student.getByRole("tab", { name: /Gráficos$/ }).click();
  const saved = student.getByRole("listitem").filter({ hasText: "Barra no gelo" });
  await saved.getByRole("button", { name: "Abrir no Estúdio" }).click();
  await expect(student.getByRole("slider", { name: "passo da malha" })).toHaveValue("0.6");
  await student.getByRole("tab", { name: "Corda vibrante" }).click();
  await expect(student.getByRole("row", { name: /Período, 2L\/c 4,54/ })).toBeVisible();
  await student.getByRole("button", { name: "Publicar no mural" }).click();
  const dialog = student.getByRole("dialog");
  await dialog.getByLabel("Título").fill("A corda do violão");
  await dialog.getByRole("button", { name: "Publicar", exact: true }).click();
  await student.getByRole("button", { name: /A corda do violão/ }).click();
  // O próprio estudo volta como estava, para corrigir no lugar.
  await student.getByRole("button", { name: "Corrigir no Estúdio" }).click();
  await expect(student.getByRole("img", { name: "Forma da corda" })).toBeVisible();
  await student.getByRole("button", { name: "Salvar correção" }).click();
  await dialog.getByLabel("Teoria utilizada").fill("Série de Fourier");
  await dialog.getByRole("button", { name: "Salvar correção" }).click();
  await expect(student.getByText("Correção salva.")).toBeVisible();
  await expect(student.getByRole("button", { name: /A corda do violão/ })).toHaveCount(1);
});

test("na rodada, as soluções ficam em sigilo até o prazo e depois são apresentadas", async ({
  browser,
}) => {
  await professor.getByRole("tab", { name: "Rodadas" }).click();
  await professor.getByRole("button", { name: "Nova rodada" }).click();
  const dialog = professor.getByRole("dialog");
  await dialog.getByLabel("Teoria em foco").fill("Equações separáveis");
  await dialog.getByLabel("Local ou link do encontro (opcional)").fill("Sala 1218");
  await expectAccessible(professor);
  await dialog.getByRole("button", { name: "Criar rodada" }).click();
  await professor.getByRole("button", { name: "Adicionar problema" }).click();
  await dialog.getByRole("button", { name: "Escolher um problema pronto" }).click();
  await dialog.locator("summary", { hasText: "Quando este animal morreu?" }).click();
  await expect(dialog.getByText("Para o professor").first()).toBeVisible();
  await expectAccessible(professor);
  await dialog.getByRole("button", { name: /Usar este problema.*animal/ }).click();
  await expect(dialog.getByRole("textbox", { name: "Enunciado" })).toContainText("carbono-14");
  await expect(dialog.getByRole("checkbox", { name: /Entregar a equação pronta à turma/ })).not.toBeChecked();
  await expectAccessible(professor);
  await dialog.getByRole("button", { name: "Publicar exercício" }).click();
  await expect(professor.getByText("Ainda sem entrega: Ana")).toBeVisible();
  await expectAccessible(professor);

  // Ana é avisada por e-mail, sem o enunciado, e o link abre a rodada na turma certa.
  const notices = () =>
    emails().filter((text) => text.startsWith("Para: ana@example.com\nAssunto: Nova rodada em EDO I\n"));
  await expect.poll(() => notices().length).toBe(1);
  expect(notices()[0]).not.toContain("carbono-14");
  const received = student.waitForResponse(/\/rounds$/);
  await student.goto(/http\S+#rodadas\/\S+/.exec(notices()[0] ?? "")?.[0] ?? "");
  await expect(student).toHaveURL(/#rodadas$/);
  // Nem a equação nem a constante, que o problema pede para encontrar, chegam ao navegador.
  expect(await (await received).text()).not.toMatch(/kN|0\.12097/);
  await expect(student.getByText(/Soluções em sigilo até/)).toBeVisible();
  await student.getByRole("button", { name: "Resolver no Estúdio" }).click();
  await expect(student.getByText("Chegar a ela faz parte do problema")).toBeVisible();
  await expect(student.getByLabel("Modelo")).toHaveCount(0);
  const equation = student.locator('math-field[aria-label="Equação"]');
  await equation.click();
  await typeMath(student, equation, "dN/dt", "ArrowRight", "=-kN");
  await expect(student.getByText("constante de decaimento")).toBeVisible();
  await expect(student.getByText(/aparecem quando a sua solução conferir/)).toBeVisible();
  await expect(student.getByRole("row", { name: /Erro do RK4/ })).toHaveCount(0);
  await expectAccessible(student);
  // O gabarito nunca vai junto com o problema.
  await expect(student.getByText("Para o professor")).toHaveCount(0);
  await student.getByRole("button", { name: "Explicar" }).click();
  const explanation = { name: "Passo 1, explicação" };
  await student.getByRole("textbox", explanation).fill("Separei.");
  // Em outro computador, com a mesma conta, o trabalho continua. Ao sair, nada dele fica lá.
  await expect(student.getByText("Rascunho salvo")).toBeVisible();
  const home = await browser.newContext();
  const elsewhere = await home.newPage();
  await elsewhere.goto(student.url());
  await signIn(elsewhere, "20260001", PASSWORD);
  await expect(elsewhere.getByRole("textbox", explanation)).toHaveValue("Separei.");
  await elsewhere.getByRole("textbox", explanation).fill("Separei as variáveis.");
  await elsewhere.getByRole("button", { name: "Sair" }).click();
  await expect(elsewhere.getByLabel("Senha")).toBeVisible();
  const kept = () => Object.keys(localStorage).filter((key) => key.startsWith("verhulst.draft"));
  expect(await elsewhere.evaluate(kept)).toEqual([]);
  await home.close();
  // Recarregar, como o celular faz ao descartar a aba, reabre o mesmo problema com o rascunho.
  await student.reload();
  await expect(student.getByText(/a sua solução fica em sigilo até/)).toBeVisible();
  await expect(student.getByText(/carbono-14 de um osso/)).toBeVisible();
  await expect(student.getByRole("textbox", { name: "Passo 1, explicação" })).toHaveValue(
    "Separei as variáveis.",
  );
  await student.goBack();
  await expect(student.getByText(/Soluções em sigilo até/)).toBeVisible();
  await student.goForward();
  await student.getByRole("button", { name: "Digitar conta" }).click();
  const solution = student.locator('math-field[aria-label="Passo 2, conta"]');
  await typeMath(student, solution, "N(t)=N_0", "ArrowRight", "e^-kt");
  await student.getByRole("button", { name: "Conferir passo 2" }).click();
  await expect(student.getByText("Solução correta")).toBeVisible();
  await expect(student.getByRole("row", { name: /Erro do RK4/ })).toBeVisible();
  await student.getByRole("button", { name: "Publicar no mural" }).click();
  const send = student.getByRole("dialog");
  await send.getByLabel("Teoria utilizada").fill("Equação separável");
  await expect(send.getByText(/Os colegas só veem a sua solução depois do prazo/)).toBeVisible();
  await send.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(student.getByText(/Em sigilo: os colegas veem a partir de/)).toBeVisible();

  const context = await browser.newContext();
  const peer = await context.newPage();
  await register(peer, "Bruno", "Sou estudante", "20260009");
  await peer.getByRole("button", { name: "Entrar com código" }).click();
  await peer.getByLabel(/Código de convite/).fill(inviteCode);
  await peer.getByRole("button", { name: "Entrar na turma" }).click();
  await peer.getByRole("tab", { name: "Rodadas" }).click();
  await expect(peer.getByText("Você ainda não entregou.")).toBeVisible();
  await expect(peer.getByText("Ana")).toHaveCount(0);

  // Bruno resolveu no papel e usa o envio geral do mural: a foto não pode escapar da rodada.
  await peer.getByRole("tab", { name: "Mural" }).click();
  await peer.getByRole("button", { name: "Enviar foto ou PDF" }).first().click();
  const upload = peer.getByRole("dialog");
  await upload.getByLabel(/É a solução de qual problema/).selectOption({ label: "Quando este animal morreu?" });
  await upload.getByLabel("Título").fill("Conta do Bruno");
  await upload.getByLabel("Arquivo").setInputFiles({
    name: "caderno.png", mimeType: "image/png", buffer: await peer.screenshot(),
  });
  await upload.getByLabel("Teoria utilizada").fill("Meia-vida");
  await expectAccessible(peer);
  await upload.getByRole("button", { name: "Enviar" }).click();
  await expect(peer.getByText(/Em sigilo: os colegas veem a partir de/)).toBeVisible();
  // Vale uma entrega por problema: enviar de novo avisa que toma o lugar da primeira.
  await peer.getByRole("button", { name: "Enviar foto ou PDF" }).first().click();
  await upload.getByLabel(/É a solução de qual problema/).selectOption({ label: "Quando este animal morreu?" });
  await expect(upload.getByText(/Você já entregou este problema.*toma o lugar daquela/)).toBeVisible();
  await peer.keyboard.press("Escape");
  // Faltou uma página: pela aba Rodadas, ele manda as duas, na ordem certa.
  await peer.getByRole("tab", { name: "Rodadas" }).click();
  await expect(peer.getByRole("button", { name: "Resolver no Estúdio" })).toHaveCount(0);
  await peer.getByRole("button", { name: /^Corrigir a entrega de Quando este animal/ }).click();
  await expect(upload.getByLabel("Teoria utilizada")).toHaveValue("Meia-vida");
  const page = async (name: string) => ({ name, mimeType: "image/png", buffer: await peer.screenshot() });
  await upload.getByLabel("Trocar o arquivo").setInputFiles([await page("pagina-2.png"), await page("caderno.png")]);
  await upload.getByRole("button", { name: "Subir caderno.png" }).click();
  await expectAccessible(peer);
  await upload.getByRole("button", { name: "Salvar correção" }).click();
  await expect(peer.getByText("Correção salva.")).toBeVisible();

  // Ana reabre a própria solução: a teoria volta, e a correção toma o lugar da entrega.
  await student.getByRole("tab", { name: "Rodadas" }).click();
  await student.getByRole("button", { name: /^Corrigir a entrega de Quando este animal/ }).click();
  await expect(student.getByText(/a sua solução fica em sigilo até/)).toBeVisible();
  await student.getByRole("textbox", { name: "Passo 1, explicação" }).fill("Separei as variáveis e integrei.");
  await student.getByRole("button", { name: "Salvar correção" }).click();
  await expect(send.getByLabel("Teoria utilizada")).toHaveValue("Equação separável");
  await expect(send.getByText(/toma o lugar da sua entrega/)).toBeVisible();
  await expectAccessible(student);
  await send.getByRole("button", { name: "Salvar correção" }).click();
  await expect(student.getByText("Correção salva.")).toBeVisible();
  await student.reload();
  await student.getByRole("tab", { name: "Mural" }).click();
  await expect(student.getByRole("button", { name: /Quando este animal morreu/ }).first()).toBeVisible();
  await expect(student.getByText("Conta do Bruno")).toHaveCount(0);

  await professor.reload();
  await expect(professor.getByText(/^Ana/).first()).toBeVisible();
  await expect(professor.getByText(/^Bruno/).first()).toBeVisible();
  await expect(professor.getByText(/Ainda sem entrega/)).toHaveCount(0);
  await expect(professor.getByRole("button", { name: /^Apresentar a solução de/ })).toHaveCount(2);
  // Um engano na data não abre as soluções: a tela pede a mesma confirmação de Encerrar agora.
  await professor.getByRole("button", { name: /^Editar Rodada 1/ }).click();
  const deadline = professor.getByLabel("Prazo");
  const chosen = await deadline.inputValue();
  await deadline.fill("2020-01-23T23:59");
  await expect(professor.getByText(/quinta-feira, 23 de janeiro de 2020.*já passou/)).toBeVisible();
  await expectAccessible(professor);
  await professor.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(professor.getByText(/As soluções de Rodada 1 abrem agora/)).toBeVisible();
  await expectAccessible(professor);
  await professor.getByRole("button", { name: "Corrigir o prazo" }).click();
  await deadline.fill(chosen);
  await professor.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(professor.getByText("Rodada atualizada.")).toBeVisible();
  await expect(professor.getByText(/Soluções em sigilo até/)).toBeVisible();
  await professor.getByRole("button", { name: "Encerrar agora" }).click();
  await dialog.getByRole("button", { name: "Encerrar e abrir soluções" }).click();
  await expect(professor.getByText("Rodada encerrada. As soluções estão abertas.")).toBeVisible();

  await peer.reload();
  await peer.getByRole("button", { name: "Apresentar a solução de Ana" }).click();
  const show = peer.getByRole("dialog");
  await expect(show.getByRole("heading", { name: "O problema" })).toBeVisible();
  await peer.keyboard.press("ArrowRight");
  await expect(show.getByText("Equação separável")).toBeVisible();
  await peer.keyboard.press("ArrowRight");
  await expect(show.getByText("Separei as variáveis e integrei.")).toBeVisible();
  await peer.keyboard.press("ArrowRight");
  const spoken = "N de t igual a N índice 0 vezes e elevado a menos k t";
  await expect(show.getByRole("img", { name: spoken })).toBeVisible();
  await peer.keyboard.press("ArrowRight");
  await expect(show.locator(".main-svg").first()).toBeVisible();
  await expectAccessible(peer);
  await peer.keyboard.press("Escape");
  await expect(show).toHaveCount(0);

  // As fotos aparecem inteiras, uma página por vez, na ordem que o Bruno escolheu.
  await peer.getByRole("button", { name: "Apresentar a solução de Bruno" }).click();
  await expect(show.getByRole("heading", { name: "O problema" })).toBeVisible();
  for (let i = 0; i < 2; i += 1) await peer.keyboard.press("ArrowRight");
  for (const name of ["caderno.png", "pagina-2.png"]) {
    const photo = show.getByRole("img", { name });
    await expect(photo.locator("canvas")).toBeInViewport({ ratio: 1 });
    await expectDrawn(photo.locator("canvas"));
    await expectAccessible(peer);
    await peer.keyboard.press("ArrowRight");
  }
  await peer.keyboard.press("Escape");
  // Encerrada, a entrega não muda mais.
  await expect(peer.getByRole("button", { name: /^Corrigir a entrega/ })).toHaveCount(0);
  await context.close();
});

test("aluno apaga a foto enviada por engano, e o professor modera a turma", async () => {
  const title = "Foto por engano";
  const dialog = student.getByRole("dialog");
  await student.getByRole("tab", { name: "Mural" }).click();
  await student.getByRole("button", { name: "Enviar foto ou PDF" }).first().click();
  await dialog.getByLabel("Título").fill(title);
  await dialog.getByLabel("Arquivo").setInputFiles({
    name: "documento.png", mimeType: "image/png", buffer: await student.screenshot(),
  });
  const upload = student.waitForResponse((r) => r.request().method() === "POST" && /submissions$/.test(r.url()));
  await dialog.getByRole("button", { name: "Enviar" }).click();
  const attachment = (await (await upload).json()).attachments[0].id;
  // Era para ser a lista: um PDF toma o lugar da foto e é apresentado página por página.
  await student.getByRole("button", { name: "Corrigir", exact: true }).click();
  await dialog.getByLabel("Trocar o arquivo").setInputFiles(SHEET);
  await dialog.getByRole("button", { name: "Salvar correção" }).click();
  await expect(student.getByText(/corrigida em/)).toBeVisible();
  await student.getByRole("button", { name: "Apresentar" }).click();
  await expect(dialog.getByRole("img", { name: "lista-1.pdf, página 1 de 2" })).toBeVisible();
  await student.keyboard.press("ArrowRight");
  const second = dialog.getByRole("img", { name: "lista-1.pdf, página 2 de 2" });
  await expect(second.locator("canvas")).toBeInViewport({ ratio: 1 });
  await expectDrawn(second.locator("canvas"));
  await student.keyboard.press("Escape");
  await student.getByLabel("Novo comentário").fill("Comentário fora de lugar");
  await student.getByRole("button", { name: "Comentar" }).click();
  await expect(student.getByText("Comentário fora de lugar")).toBeVisible();

  await professor.reload();
  await professor.getByRole("tab", { name: "Mural" }).click();
  await professor.getByRole("button", { name: new RegExp(title) }).click();
  await professor.getByRole("button", { name: /^Excluir comentário de Ana/ }).click();
  const confirm = professor.getByRole("dialog");
  await confirm.getByRole("button", { name: "Excluir comentário" }).click();
  await expect(professor.getByText("Comentário excluído.")).toBeVisible();
  await expect(professor.getByText("Comentário fora de lugar")).toHaveCount(0);

  await student.getByRole("button", { name: "Excluir", exact: true }).click();
  await expectAccessible(student);
  await dialog.getByRole("button", { name: "Excluir publicação" }).click();
  await expect(student.getByText("Publicação excluída.")).toBeVisible();
  await expect(student.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
  // Some do servidor também para quem guardou o endereço do arquivo.
  const status = await student.evaluate(async (id) => {
    const { access_token } = await (await fetch("/api/v1/auth/refresh", { method: "POST" })).json();
    const headers = { Authorization: `Bearer ${access_token}` };
    return (await fetch(`/api/v1/attachments/${id}/file`, { headers })).status;
  }, attachment);
  expect(status).toBe(404);

  await professor.getByRole("button", { name: "Novo exercício" }).click();
  await confirm.getByLabel("Título").fill("Exercício repetido");
  await confirm.getByRole("button", { name: "Publicar exercício" }).click();
  await expect(professor.getByRole("heading", { name: "Exercício repetido" })).toBeVisible();
  await professor.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(confirm.getByText(/As soluções já enviadas não são apagadas/)).toBeVisible();
  await confirm.getByRole("button", { name: "Excluir exercício" }).click();
  await expect(professor.getByText("Exercício excluído.")).toBeVisible();
  await expect(professor.getByRole("button", { name: /Exercício repetido/ })).toHaveCount(0);
});

test("acadêmico escreve um trabalho a partir da solução, e o professor devolve", async () => {
  await student.getByRole("tab", { name: "Caderno" }).click();
  await student.getByLabel("Título do novo trabalho").fill("Datação por carbono-14");
  await student.getByRole("button", { name: "Começar um trabalho" }).click();
  const parts = student.getByRole("navigation", { name: "Partes do trabalho" });
  await parts.getByRole("button", { name: "Autoria" }).click();
  await expect(student.getByLabel("Nome do autor 1")).toHaveValue("Ana");
  await student.getByLabel("Instituição do autor 1").fill("Escola A");
  await student.getByRole("button", { name: "Acrescentar orientador" }).click();
  await student.getByLabel("Nome do orientador 1").fill("Helena");
  await expectAccessible(student);
  await parts.getByRole("button", { name: "Desenvolvimento" }).click();
  await student.getByRole("button", { name: "Trazer uma solução minha" }).click();
  await student.getByRole("button", { name: /^Trazer Datar|^Trazer Quando este animal/ }).click();
  const text = student.getByRole("textbox", { name: "Desenvolvimento" });
  await expect(text).toContainText("Separei as variáveis e integrei.");
  await parts.getByRole("button", { name: "Referências" }).click();
  await student.getByRole("button", { name: "Usar (ZILL, 2016)" }).click();
  await expect(student.getByText("Ainda não citada no texto.")).toBeVisible();
  await expectAccessible(student);
  // O gráfico que ela salvou na primeira aula vira figura.
  await parts.getByRole("button", { name: "Figuras" }).click();
  await student.getByRole("button", { name: "Usar Questão 1" }).click();
  await student.getByLabel("Legenda da figura 1").fill("A população se aproxima de K quando t → ∞.");
  await student.getByRole("button", { name: "Usar Barra no gelo" }).click();
  await expect(student.getByText("Figura 2: Barra no gelo")).toBeVisible();
  await expectAccessible(student);
  await student.getByLabel(/Deixar o professor de EDO I ler/).check();
  await expect(student.getByText("Salvo", { exact: true })).toBeVisible();

  // O servidor para de responder, e a página é recarregada: o texto volta e é salvo sozinho.
  const introduction = student.getByRole("textbox", { name: "Introdução" });
  await student.route("**/api/v1/notebooks/*", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await parts.getByRole("button", { name: "Introdução" }).click();
  await introduction.click();
  await student.keyboard.type("Escrito sem rede.");
  await expect(student.getByText("Sem conexão")).toBeVisible();
  await expectAccessible(student);
  const warning = student.waitForEvent("dialog");
  const reloading = student.reload();
  const dialog = await warning;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
  await reloading;
  await student.unroute("**/api/v1/notebooks/*");
  await expect(student.getByText("Há mudanças não salvas, guardadas neste navegador")).toBeVisible();
  await student.getByRole("button", { name: "Abrir Datação por carbono-14" }).click();
  await expect(student.getByText(/Recuperamos mudanças que não tinham chegado ao servidor/)).toBeVisible();
  await expect(introduction).toContainText("Escrito sem rede.");
  await expect(student.getByText("Salvo", { exact: true })).toBeVisible();

  // Outra aba grava antes: esta não passa por cima e deixa escolher.
  const other = await studentContext.newPage();
  await other.goto("/#caderno");
  await other.getByRole("button", { name: "Abrir Datação por carbono-14" }).click();
  await other.getByRole("textbox", { name: "Introdução" }).click();
  await other.keyboard.press("Control+End");
  await other.keyboard.type(" E da outra aba.");
  await expect(other.getByText("Salvando…")).toBeVisible();
  await expect(other.getByText("Salvo", { exact: true })).toBeVisible();
  await other.close();
  // No celular, quem escreve não vê o alto da página: o aviso acompanha a rolagem.
  const desktop = student.viewportSize();
  await student.setViewportSize({ width: 390, height: 700 });
  await introduction.click();
  await student.keyboard.type("Meu. ");
  await expect(student.getByText(/alterado em outra aba ou aparelho/)).toBeInViewport({ ratio: 1 });
  await expect(introduction).toBeInViewport();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Ficar com a versão salva" }).click();
  if (desktop) await student.setViewportSize(desktop);
  await expect(introduction).toContainText("E da outra aba.");
  await expect(introduction).not.toContainText("Meu.");
  await expect(student.getByText("Salvo", { exact: true })).toBeVisible();

  const [pdf] = await Promise.all([
    student.waitForEvent("download"),
    student.getByRole("button", { name: "Baixar PDF" }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe("datacao-por-carbono-14.pdf");
  // As fontes vão dentro do arquivo; a segunda só entra porque a legenda tem → e ∞.
  const content = readFileSync(await pdf.path(), "latin1");
  for (const font of ["Arimo-Regular", "DejaVuSans"]) expect(content).toContain(`+${font}`);
  const [tex] = await Promise.all([
    student.waitForEvent("download"),
    student.getByRole("button", { name: "Baixar LaTeX" }).click(),
  ]);
  const source = readFileSync(await tex.path(), "utf8");
  expect(source).toContain("\\section{Desenvolvimento}");
  expect(source).toContain("Orientação: Helena");

  await professor.getByRole("tab", { name: "Caderno" }).click();
  await professor.getByRole("button", { name: "Abrir Datação por carbono-14" }).click();
  await professor.getByRole("button", { name: "Devolutiva do professor" }).click();
  await professor.getByLabel("Devolutiva", { exact: true }).fill("Cite Zill no referencial.");
  await professor.getByRole("button", { name: "Enviar devolutiva" }).click();
  await expect(professor.getByText("Devolutiva enviada.")).toBeVisible();
  await expectAccessible(professor);
  // A barra avisa a autora, mesmo em outra aba, até ela abrir.
  await student.getByRole("button", { name: "Cadernos" }).click();
  await student.getByRole("tab", { name: "Mural" }).click();
  await student.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await student.getByRole("tab", { name: "Caderno 1 nova devolutiva" }).click();
  await expect(student.getByText("Nova devolutiva", { exact: true })).toBeVisible();
  await expectAccessible(student);
  await student.getByRole("button", { name: "Abrir Datação por carbono-14" }).click();
  await student.getByRole("button", { name: /Devolutiva do professor/ }).click();
  await expect(student.getByText("Cite Zill no referencial.")).toBeVisible();
  await expect(student.getByRole("tab", { name: "Caderno", exact: true })).toBeVisible();
  // Ela muda o texto, e o professor vê que há o que reler.
  await parts.getByRole("button", { name: "Introdução" }).click();
  await introduction.click();
  await student.keyboard.type("Segundo Zill. ");
  await expect(student.getByText("Salvando…")).toBeVisible();
  await expect(student.getByText("Salvo", { exact: true })).toBeVisible();
  await professor.getByRole("button", { name: "Cadernos" }).click();
  await expect(professor.getByText("Mudou depois da sua devolutiva")).toBeVisible();
});

test("quem sai da turma continua com o próprio caderno, inclusive as figuras", async () => {
  await professor.getByRole("tab", { name: "Turma", exact: true }).click();
  await professor.getByRole("button", { name: "Remover Ana" }).click();
  const dialog = professor.getByRole("dialog");
  await expect(dialog.getByText(/os cadernos de pesquisa continuam com quem os escreveu/)).toBeVisible();
  await dialog.getByRole("button", { name: "Remover aluno" }).click();
  await expect(professor.getByText("Aluno removido da turma.")).toBeVisible();

  await student.reload();
  await expect(student.getByRole("combobox", { name: "Turma" })).toHaveCount(0);
  await student.getByRole("tab", { name: "Mural" }).click();
  await expect(student.getByRole("heading", { name: "Comece por uma turma" })).toBeVisible();
  await student.getByRole("tab", { name: "Caderno" }).click();
  await student.getByRole("button", { name: "Abrir Datação por carbono-14" }).click();
  const text = student.getByRole("textbox", { name: "Introdução" });
  await text.click();
  await student.keyboard.type("Escrita depois da turma.");
  await expect(student.getByText("Salvando…")).toBeVisible();
  await expect(student.getByText("Salvo", { exact: true })).toBeVisible();
  await expectAccessible(student);
  const files: string[] = [];
  student.on("download", (download) => files.push(download.suggestedFilename()));
  await student.getByRole("button", { name: "Baixar LaTeX" }).click();
  await expect
    .poll(() => files.sort())
    .toEqual(["datacao-por-carbono-14.tex", "figura-1.png", "figura-2.png"]);
});

test("a barra superior cabe em uma linha a partir de 1024 px", async () => {
  // Nome comprido e a aba Turma: o caso mais largo.
  await professor.getByRole("button", { name: "Nova turma" }).click();
  const dialog = professor.getByRole("dialog");
  await dialog.getByLabel("Nome da turma").fill("Equações Diferenciais Ordinárias, turma da noite");
  await dialog.getByRole("button", { name: "Criar turma" }).click();
  await expect(professor.getByRole("tab", { name: "Turma", exact: true })).toBeVisible();
  for (const width of [1024, 1280, 1599, 1600]) {
    await professor.setViewportSize({ width, height: 768 });
    expect((await professor.getByRole("banner").boundingBox())?.height).toBeLessThanOrEqual(52);
    for (const name of ["Aulas", "Rodadas", /Gráficos$/, "Caderno", /^Dúvidas/, /^Turma$/]) {
      await expect(professor.getByRole("tab", { name })).toBeInViewport({ ratio: 1 });
    }
    await expect(professor.getByRole("button", { name: "Sair" })).toBeInViewport({ ratio: 1 });
  }
  // Abaixo disso, a turma em uma linha e, na outra, todas as abas, sem precisar arrastar.
  for (const [width, height] of [
    [1023, 100],
    [640, 100],
    [375, 132],
  ] as const) {
    await professor.setViewportSize({ width, height: 800 });
    expect((await professor.getByRole("banner").boundingBox())?.height).toBeLessThanOrEqual(height);
    for (const name of ["Aulas", /^Dúvidas/, /^Turma$/]) {
      await expect(professor.getByRole("tab", { name })).toBeInViewport({ ratio: 1 });
    }
  }
  await expectAccessible(professor);
});

test("no celular, Mais abre o que não cabe na barra, e o foco volta para ele", async () => {
  await professor.setViewportSize({ width: 375, height: 800 });
  await expect(professor.getByRole("button", { name: "Minha conta" })).toBeHidden();
  const more = professor.getByRole("button", { name: "Mais" });
  await more.click();
  const options = professor.getByRole("dialog", { name: "Mais opções" });
  await expect(options.getByText(/^EDO-/)).toBeVisible();
  await expect(options.getByRole("button", { name: "Sair" })).toBeVisible();
  await expectAccessible(professor);
  await options.getByRole("button", { name: "Minha conta" }).click();
  await expect(professor.getByRole("dialog", { name: "Minha conta" })).toBeVisible();
  await expect(options).toBeHidden();
  await professor.keyboard.press("Escape");
  await expect(professor.getByRole("dialog")).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("se o arquivo de uma aba não chega, a página recarrega uma vez e depois explica", async () => {
  // Como depois de uma atualização do sistema: a página aberta pede um arquivo que não existe mais.
  const page = await professorContext.newPage();
  await page.goto("/#mural");
  await expect(page.getByRole("tab", { name: "Mural", selected: true })).toBeVisible();
  let reloads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) reloads += 1;
  });
  await page.route("**/assets/Library-*.js", (route) => route.fulfill({ status: 404 }));
  await page.getByRole("tab", { name: /Gráficos$/ }).click();
  await expect(page.getByText(/Esta parte não pôde ser baixada/)).toBeVisible();
  expect(reloads).toBe(1);
  await expectAccessible(page);
  await page.getByRole("tab", { name: "Rodadas" }).click();
  await expect(page.getByRole("heading", { name: "Rodadas de problemas" })).toBeVisible();

  await page.unroute("**/assets/Library-*.js");
  await page.getByRole("tab", { name: /Gráficos$/ }).click();
  await page.getByRole("button", { name: "Recarregar a página" }).click();
  await expect(page.getByText(/Nenhum gráfico salvo/)).toBeVisible();
  await page.close();
});

test("no fim do semestre, a turma é arquivada e, depois, excluída", async () => {
  await professor.setViewportSize({ width: 1280, height: 800 });
  await professor.getByRole("tab", { name: "Turma", exact: true }).click();
  const own = professor.getByRole("region", { name: "Dados da turma" });
  const code = own.getByText(/^EDO-/);
  const leaked = await code.innerText();
  await own.getByRole("button", { name: "Trocar código" }).click();
  await expect(professor.getByText(/O novo código é EDO-/)).toBeVisible();
  await expect(code).not.toHaveText(leaked);

  await student.getByRole("button", { name: "Entrar em turma" }).click();
  const joining = student.getByRole("dialog");
  await joining.getByLabel("Código de convite").fill(leaked);
  await joining.getByRole("button", { name: "Entrar na turma" }).click();
  await expect(joining.getByText("Código de convite não encontrado.")).toBeVisible();
  await joining.getByLabel("Código de convite").fill(await code.innerText());
  await joining.getByRole("button", { name: "Entrar na turma" }).click();
  await expect(joining).toHaveCount(0);

  const dialog = professor.getByRole("dialog");
  await own.getByRole("button", { name: "Editar nome e descrição" }).click();
  await dialog.getByLabel("Nome da turma").fill("EDO à noite");
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(professor.getByRole("combobox", { name: "Turma" })).toHaveAttribute("title", "EDO à noite");
  await expectAccessible(professor);
  await own.getByRole("button", { name: "Arquivar" }).click();
  await dialog.getByRole("button", { name: "Arquivar turma" }).click();
  await expect(professor.getByText(/Turma arquivada em .*, só para leitura/)).toBeVisible();

  // Em nenhuma aba o aluno encontra o que o servidor recusaria.
  await student.reload();
  await expect(student.getByRole("combobox", { name: "Turma" })).toHaveAttribute("title", "EDO à noite");
  const writes = /^(Enviar|Publicar|Salvar|Resolver|Corrigir|Comentar|Tirar)/;
  for (const name of ["Aulas", "Rodadas", "Mural", "Estúdio", /Gráficos$/, /^Dúvidas/]) {
    await student.getByRole("tab", { name }).click();
    await expect(student.getByText(/Turma arquivada em/)).toBeVisible();
    await expect(student.getByText(/^(Carregando|Abrindo)/)).toHaveCount(0);
    await expect(student.getByRole("button", { name: writes })).toHaveCount(0);
    await expectAccessible(student);
  }

  await own.getByRole("button", { name: "Excluir turma" }).click();
  await expect(dialog.getByText("Não dá para desfazer.")).toBeVisible();
  await dialog.getByRole("button", { name: "Excluir turma" }).click();
  await expect(professor.getByText("Turma excluída.")).toBeVisible();
  await expect(professor.getByRole("combobox", { name: "Turma" })).toHaveAttribute("title", "EDO I");
  await student.reload();
  await expect(student.getByRole("tab", { name: "Caderno" })).toBeVisible();
  await expect(student.getByRole("option", { name: "EDO à noite" })).toHaveCount(0);
});

test("os fluxos rodam sob a política de segurança, e a sessão fica fora do JavaScript", async () => {
  expect(violations).toEqual([]);
  const visible = await student.evaluate(() => document.cookie + JSON.stringify(localStorage));
  expect(visible).not.toContain("verhulst_refresh");
  expect(visible).not.toMatch(/eyJ/);
  const cookies = await studentContext.cookies("http://localhost:4174/api/v1/auth/refresh");
  expect(cookies.find((cookie) => cookie.name === "verhulst_refresh")).toMatchObject({
    httpOnly: true,
    sameSite: "Strict",
  });
});
