import { expect, it } from "vitest";

import { docToMarkdown, markdownToDoc } from "./richMarkdown";

const roundTrip = (source: string) => docToMarkdown(markdownToDoc(source));

it.each([
  "Um lago tem **10 mil** peixes, com $K=100$.",
  "### Dados\n\n* taxa $r$\n* capacidade *máxima*",
  "1. Separe as variáveis\n2. Integre",
  "Resolva:\n\n$$\n\\frac{dP}{dt}=rP\n$$\n\nDepois, interprete.",
  "**negrito e *itálico* juntos**",
  "> Dica\n\n---\n\n`dt` e [site](https://example.com)",
  "",
])("preserva o que o editor sabe mostrar: %s", (source) => {
  const saved = roundTrip(source);
  expect(saved.replaceAll("***\n", "---\n")).toBe(source);
  expect(roundTrip(saved)).toBe(saved);
});

it("não deixa símbolos comuns virarem formatação", () => {
  const text = "Custa R$ 5 ou R$ 10, a*b*c, _x_, # não é título e 1. também não";
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
  expect(markdownToDoc(docToMarkdown(doc))).toEqual({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text, marks: [] }] }],
  });
});

it("mostra como texto o que não sabe representar", () => {
  expect(markdownToDoc("<b>oi</b>").content?.[0]?.content?.map((n) => n.text).join("")).toBe("<b>oi</b>");
});
