import { expect, it } from "vitest";

import { translateNotice } from "./spokenEditor";

const raw = String.raw;
const now = { before: "P=rP", after: "P=rP", selected: "", atCursor: "" };

it.each([
  ["passa por uma letra", ` 'capital P' `, { atCursor: "P" }, "P"],
  ["chega ao fim da conta", " 'T'; end of mathfield", { atCursor: "t" }, "t, fim da conta"],
  ["entra no expoente", "start of superscript: ", { atCursor: "" }, "início do expoente"],
  [
    "sai da fração",
    `out of fraction;<mark name="a"/> the fraction 'R' over 'K'. End fraction.; end of mathfield`,
    { atCursor: raw`\frac{r}{K}` },
    "saiu da fração, r sobre K, fim da conta",
  ],
  [
    "sai de um lugar dentro de outro",
    "out of superscript;out of numerator; plus ",
    { atCursor: "+" },
    "saiu do expoente, saiu do numerador, mais",
  ],
  ["está em um lugar sem nome", "start of first: ", {}, "início do trecho"],
  ["escreve o nome de uma função", "sen", { atCursor: raw`\operatorname{sen}` }, "seno"],
  [
    "abre uma fração",
    "selected: placeholder",
    { selected: raw`\placeholder{}` },
    "selecionado: espaço para preencher",
  ],
  ["seleciona", "selected: 'R'", { selected: "rP" }, "selecionado: r P"],
  ["apaga uma letra", "deleted: 'R'", { after: "P=P" }, "apagado r"],
  [
    "apaga uma fração",
    "deleted: the fraction",
    { before: raw`P=\frac{r}{K}+1`, after: "P=+1" },
    "apagado r sobre K",
  ],
])("quando o cursor %s", (_, notice, change, expected) => {
  expect(translateNotice(notice, { ...now, ...change })).toBe(expected);
});
