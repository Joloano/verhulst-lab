// @vitest-environment node
import { renderToBuffer } from "@react-pdf/renderer";
import { expect, it } from "vitest";

import { expandDisplayMath } from "../math/displayMath";
import { latexToSvg } from "../math/latex";
import { ReportDocument } from "./pdf";
import { toLatin1 } from "./PdfMarkdown";
import { type Report, reportFilename } from "./report";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

it("gera um PDF com enunciado, passos e fórmulas", async () => {
  const report: Report = {
    title: "Exercício de população",
    statement: "Considere $P(0)=10$ e **capacidade** $K$.",
    steps: "1. Separe:\n\n$$\\int \\frac{dP}{P(1-P/K)} = \\int r\\,dt$$\n\n- $\\text{ação}$ → `fim`",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
    parameters: [{ label: "r", value: "0,5" }],
    diagnostics: [{ label: "Inflexão", value: "P = 50" }],
    figure: { data: [], layout: {} },
  };
  const buffer = await renderToBuffer(<ReportDocument report={report} chart={PIXEL} />);
  expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
  expect(buffer.length).toBeGreaterThan(3000);
});

it("recusa LaTeX inválido e não aceita comandos de HTML", () => {
  expect(latexToSvg("\\foo")).toBeNull();
  expect(latexToSvg("\\href{javascript:alert(1)}{x}")).toBeNull();
  expect(latexToSvg("\\text{<img src=x>}")?.markup).not.toContain("<img");
});

it("cria nomes de arquivo seguros e adapta símbolos ao PDF", () => {
  expect(reportFilename("Lista 1: Equação/Logística", "pdf")).toBe("lista-1-equacao-logistica.pdf");
  expect(reportFilename("???", "png")).toBe("resolucao.png");
  expect(toLatin1("ação → ∞ λ")).toBe("ação -> infinito ?");
});

it("trata $$ em uma única linha como bloco, preservando texto e recuo", () => {
  expect(expandDisplayMath("a\n  $$x^2$$\nb")).toBe("a\n  $$\n  x^2\n  $$\nb");
  expect(expandDisplayMath("custa $$5 e $$6 hoje")).toBe("custa $$5 e $$6 hoje");
});
