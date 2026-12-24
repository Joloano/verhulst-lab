// @vitest-environment node
import { renderToBuffer } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { Notebook } from "../api/notebooks";
import { expandDisplayMath } from "../math/displayMath";
import { latexToSvg } from "../math/latex";
import { ANONYMOUS } from "../notebook/authorship";
import { NotebookDocument } from "../notebook/pdf";
import { drawable, loadFonts } from "./fonts";
import { ReportDocument } from "./pdf";
import { type Report, reportFilename } from "./report";

vi.hoisted(() => {
  // No navegador, as fontes vêm do servidor; aqui, do disco.
  vi.stubGlobal("location", { href: "http://localhost/" });
  vi.stubGlobal("fetch", async (url: string) => {
    const { readFile } = await import("node:fs/promises");
    const { pathname } = new URL(url);
    return new Response(await readFile(pathname.startsWith("/@fs/") ? pathname.slice(4) : `.${pathname}`));
  });
});
beforeAll(loadFonts);

type Pdf = Parameters<typeof renderToBuffer>[0];
/** O leitor separa trechos de fontes diferentes, e uma palavra longa pode ter quebrado de linha. */
const compact = (text: string) => text.replace(/[\s-]+/g, "");
/** Um trecho de texto e onde ele ficou, em pontos. O `y` é o da linha de base. */
interface Spot {
  text: string;
  page: number;
  x: number;
  y: number;
}
/** Gera o PDF e lê o texto de volta, como quem o abre e copia. */
async function textOf(document: ReactElement) {
  const buffer = await renderToBuffer(document as Pdf);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const file = await getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  const words: string[] = [];
  const spots: Spot[] = [];
  /** Onde termina a palavra mais à direita, em pontos. */
  let right = 0;
  for (let page = 1; page <= file.numPages; page += 1) {
    const { items } = await (await file.getPage(page)).getTextContent();
    for (const item of items) {
      if (!("str" in item)) continue;
      const [x, y] = [Number(item.transform[4]), Number(item.transform[5])];
      words.push(item.str);
      if (item.str.trim()) spots.push({ text: item.str, page, x, y });
      right = Math.max(right, x + item.width);
    }
  }
  const raw = words.join(" ");
  const { info } = await file.getMetadata();
  return { raw, text: compact(raw), spots, right, info, source: buffer.toString("latin1") };
}

/** As linhas na ordem em que se lê, cada uma da esquerda para a direita. */
function linesOf(spots: Spot[]): Spot[][] {
  const lines: Spot[][] = [];
  for (const spot of [...spots].sort((a, b) => a.page - b.page || b.y - a.y)) {
    const line = lines.at(-1);
    if (line?.[0]?.page === spot.page && line[0].y - spot.y < 2) line.push(spot);
    else lines.push([spot]);
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x));
}

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const report: Report = {
  title: "Exercício de população",
  statement: "Considere $P(0)=10$ e **capacidade** $K$.",
  steps: "1. Separe:\n\n$$\\int \\frac{dP}{P(1-P/K)} = \\int r\\,dt$$\n\n- $\\text{ação}$ → `fim`",
  latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
  parameters: [{ label: "r", value: "0,5" }],
  diagnostics: [{ label: "Inflexão", value: "P = 50" }],
  figure: { data: [], layout: {} },
};

it("gera um PDF com enunciado, passos e fórmulas, e com as fontes dentro dele", async () => {
  const { text, source } = await textOf(<ReportDocument report={report} chart={PIXEL} />);
  expect(source).toMatch(/^%PDF-/);
  expect(text).toContain(compact("Exercício de população Enunciado Considere e capacidade. Equação"));
  expect(text).toContain("→fim");
  expect(source).toMatch(/BaseFont \/[A-Z]{6}\+Arimo/);
  expect(source).not.toMatch(/BaseFont \/Helvetica/);
});

describe("o texto sai no PDF como foi escrito", () => {
  const greek = "ΓΔΘΛΞΠΣΦΨΩ αβγδεζηθικλμνξοπρσςτυφχψω ϕ ϑ ϵ έ ώ";
  const names = "Šolín Dvořák Łukasiewicz Erdős Çengel Gauß Ångström Đoković Nguyễn Trần Ляпунов";
  const symbols = "≤ ≥ ≠ ≈ ∞ ∂ ∇ ∫ √ ∑ ∏ − ± × ÷ · → ⇒ ⇔ ∈ ∉ ∀ ∃ ⊂ ∪ ∩ ∅ ∝ ℝ ℂ x² y³ aₙ e⁻ⁿ 30° ½ – “aspas” … • ✓";

  it.each([
    ["letras gregas", greek],
    ["nomes de outras línguas", names],
    ["símbolos", symbols],
  ])("%s, em texto normal, negrito, itálico, código e tabela", async (_, sample) => {
    const everywhere: Report = {
      ...report,
      title: sample,
      statement: `${sample}\n\n**${sample}**\n\n*${sample}*\n\n\`${sample}\``,
      parameters: [{ label: sample, value: sample }],
    };
    const { text } = await textOf(<ReportDocument report={everywhere} chart={PIXEL} />);
    expect(text).not.toMatch(/[?□]/);
    // Título, quatro formas no enunciado e duas colunas da tabela.
    const lost = sample.split(" ").filter((word) => text.split(compact(word)).length - 1 < 7);
    expect(lost).toEqual([]);
  });

  it("também no caderno, do título às legendas", async () => {
    const notebook = {
      title: "A difusividade α", author: { id: "s", name: "Nguyễn Ana" },
      content: {
        authors: [],
        advisors: [],
        sections: { introduction: "a difusividade α e o autovalor λ" },
        references: ["ŠOLÍN, P. **Partial Differential Equations**."],
        figures: [{ graph_id: "g", caption: "Quando t → ∞, u ≤ θ" }],
      },
    } as unknown as Notebook;
    const { text } = await textOf(<NotebookDocument notebook={notebook} images={[PIXEL]} />);
    for (const part of [
      "A difusividade α", "Nguyễn Ana", "a difusividade α e o autovalor λ", "ŠOLÍN, P.",
      "Figura 1: Quando t → ∞, u ≤ θ",
    ]) {
      expect(text).toContain(compact(part));
    }
  });

  it("no caderno, a autoria completa ou nenhuma, também nas propriedades do arquivo", async () => {
    const authors = [
      { name: "Ana Lima", institution: "Escola A", email: "ana@example.com" },
      { name: "Bruno Reis", institution: "Instituto B", email: "" },
    ];
    const advisors = [{ name: "Helena Duarte", institution: "Escola A", email: "" }];
    const notebook = {
      title: "Datação",
      author: { id: "s", name: "Ana Lima" },
      content: {
        authors,
        advisors,
        sections: { introduction: "Texto." },
        references: [],
        figures: [],
      },
    } as unknown as Notebook;
    const signed = await textOf(<NotebookDocument notebook={notebook} images={[]} />);
    for (const part of [
      "Ana Lima¹, Bruno Reis²",
      "Orientação: Helena Duarte¹",
      "¹ Escola A",
      "² Instituto B",
      "ana@example.com",
    ]) {
      expect(signed.text).toContain(compact(part));
    }
    expect(signed.info).toMatchObject({ Title: "Datação", Author: "Ana Lima; Bruno Reis" });

    const blind = await textOf(
      <NotebookDocument notebook={notebook} images={[]} byline={ANONYMOUS} />,
    );
    expect(blind.text).toContain("Texto.");
    expect(blind.text).not.toMatch(/Lima|Escola|example/);
    expect(JSON.stringify(blind.info)).not.toMatch(/Lima|Bruno/);
  });

  it("um nome com acentos fica todo na mesma fonte", async () => {
    const name = "Nguyễn Dvořák Šolín";
    const named = { ...report, title: name, statement: `${name} **${name}** *${name}*`, steps: "" };
    const { source } = await textOf(<ReportDocument report={named} chart={PIXEL} />);
    expect(source).toContain("+Arimo-Bold");
    expect(source).not.toContain("+DejaVu");
  });

  it("não hifeniza pelas regras do inglês, nem um trecho de código", async () => {
    // Cabem duas por linha, e sobra espaço para um pedaço da terceira.
    const code = `\`${"inconstitucionalissimamente_ ".repeat(9).trim()}\``;
    const { raw } = await textOf(<ReportDocument report={{ ...report, steps: code }} chart={PIXEL} />);
    expect(raw).not.toContain("-");
  });

  it("não deixa um endereço ou uma palavra longa sair da página", async () => {
    const url = `https://www.exemplo.edu.br/${"equacoes-diferenciais/".repeat(8)}`;
    const long: Report = {
      ...report,
      title: "Desenvolvimento populacional e desenvolvimento econômico em desenvolvimento",
      statement: `Consulte ${url} antes.`,
      // O texto dentro de uma fórmula usa outra escala, e não serve para medir a margem.
      steps: "",
    };
    const { text, right } = await textOf(<ReportDocument report={long} chart={PIXEL} />);
    expect(text).toContain(compact(long.title));
    expect(text).toContain(compact(url));
    expect(right).toBeLessThanOrEqual(595 - 44 + 1);
    // Uma palavra comprida sem barras nem hífens também cabe.
    const endless = { ...long, title: "x".repeat(200) };
    expect((await textOf(<ReportDocument report={endless} chart={PIXEL} />)).right).toBeLessThan(552);
  });

  it("junta o acento separado da letra, e só o que nenhuma fonte tem vira □", () => {
    expect(drawable("ac\u0327a\u0303o → ∞ λ")).toBe("ação → ∞ λ");
    expect(drawable("Pronto ✓ 🎉❤️\nfim")).toBe("Pronto ✓ □❤\nfim");
  });
});

describe("texto e fórmulas dividem a linha", () => {
  /** Pedaço de uma fórmula que sai no PDF como texto e, por isso, tem posição. */
  const MARK = String.raw`\text{ã}`;
  const FRACTION = String.raw`$\frac{dP}{dt}$`;
  const LEFT = 3 * 28.35;
  const RIGHT = 595 - 2 * 28.35;
  const inReport = (steps: string) =>
    textOf(<ReportDocument report={{ ...report, statement: "", steps }} chart={PIXEL} />);
  const inNotebook = (introduction: string) => {
    const content = { authors: [], advisors: [], sections: { introduction }, references: [], figures: [] };
    const notebook = { title: "T", author: { id: "s", name: "A" }, content } as unknown as Notebook;
    return textOf(<NotebookDocument notebook={notebook} images={[]} />);
  };

  it("nenhuma linha começa com um espaço nem com a vírgula de uma fórmula", async () => {
    const prose = "O crescimento perde força à medida que a população se aproxima do limite do lago. ";
    // Cada parágrafo começa um "i" depois do anterior, que é mais estreito que um espaço ou uma
    // vírgula. Assim, em algum deles, só ela ou ele não caberia na linha.
    const text = Array.from({ length: 16 }, (_, i) =>
      [prose.repeat(2), `$${MARK}$, `.repeat(60)].map((part) => `${"i".repeat(i + 1)} ${part}`),
    );
    const { spots } = await inNotebook(text.flat().join("\n\n"));
    // Fora o título, o autor e os números das páginas.
    const starts = linesOf(spots).flatMap(([first]) =>
      first && !/^(?:T|A|\d)$/.test(first.text) ? first : [],
    );
    expect(starts.length).toBeGreaterThan(60);
    for (const { text: start, x } of starts) {
      expect(start).not.toMatch(/^[\s,]/);
      expect(x).toBeCloseTo(LEFT, 1);
    }
  });

  it.each([
    ["relatório", inReport, 10, 1.4],
    ["caderno", inNotebook, 11, 1.5],
  ])("a fórmula assenta na linha de base do texto: %s", async (_, render, size, leading) => {
    const { spots } = await render(
      `${`palavra ${FRACTION} `.repeat(30)}\\\nantes ($${MARK}$) fim\n\nDepois`,
    );
    const at = (pattern: RegExp) => spots.find(({ text }) => pattern.test(text))?.y ?? NaN;
    expect(at(/^ã$/)).toBeCloseTo(at(/antes/), 1);
    expect(at(/^ã$/)).toBeCloseTo(at(/fim/), 1);
    // As frações afastam as linhas, e o parágrafo seguinte começa abaixo de todas elas.
    expect(at(/fim/) - at(/Depois/)).toBeCloseTo(size * leading + 6, 1);
  });

  it("as palavras continuam em ordem de uma página para a outra", async () => {
    const order = Array.from({ length: 1000 }, (_, i) => i);
    const { spots } = await inNotebook(
      order.map((i) => (i % 5 === 0 ? `${FRACTION}, p${i}` : `p${i}`)).join(" "),
    );
    const read = linesOf(spots).flat().map(({ text }) => text).join(" ").matchAll(/p(\d+)/g);
    expect(spots.at(-1)?.page).toBeGreaterThan(1);
    expect([...read].map(([, number]) => Number(number))).toEqual(order);
  });

  it("uma fórmula larga encolhe até caber na coluna, também dentro de uma lista", async () => {
    const wide = `x=${"a+b+c+".repeat(16)}${MARK}`;
    const { spots } = await inNotebook(`$$${wide}$$\n\n- $${wide}$`);
    const ends = spots.filter(({ text }) => text === "ã");
    expect(ends).toHaveLength(2);
    for (const { x } of ends) expect(x).toBeLessThan(RIGHT);
  });
});

it("recusa LaTeX inválido e não aceita comandos de HTML", () => {
  expect(latexToSvg("\\foo")).toBeNull();
  expect(latexToSvg("\\href{javascript:alert(1)}{x}")).toBeNull();
  expect(latexToSvg("\\text{<img src=x>}")?.markup).not.toContain("<img");
});

it("cria nomes de arquivo seguros", () => {
  expect(reportFilename("Lista 1: Equação/Logística", "pdf")).toBe("lista-1-equacao-logistica.pdf");
  expect(reportFilename("???", "png")).toBe("resolucao.png");
});

it("trata $$ em uma única linha como bloco, preservando texto e recuo", () => {
  expect(expandDisplayMath("a\n  $$x^2$$\nb")).toBe("a\n  $$\n  x^2\n  $$\nb");
  expect(expandDisplayMath("custa $$5 e $$6 hoje")).toBe("custa $$5 e $$6 hoje");
});
