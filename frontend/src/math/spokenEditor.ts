/**
 * O que o editor de contas diz a quem usa leitor de tela.
 *
 * Ele põe no próprio nome a conta em inglês, com marcas de síntese de voz no meio, e avisa em inglês
 * por onde o cursor passa. Aqui o nome e os avisos são trocados pelos nossos, em português.
 */
import type { MathfieldElement } from "mathlive";

import { plainLatex } from "./plainLatex";
import { describeMath } from "./speech";

/** Partes de uma conta em que o cursor entra e de onde sai. */
const PLACES: Readonly<Record<string, string>> = {
  mathfield: "da conta",
  "math field": "da conta",
  numerator: "do numerador",
  denominator: "do denominador",
  fraction: "da fração",
  superscript: "do expoente",
  subscript: "do índice",
  "superscript and subscript": "do índice e do expoente",
  "subscript-superscript": "do expoente",
  radicand: "da raiz",
  "square root": "da raiz",
  index: "do índice da raiz",
  delimiter: "dos parênteses",
  array: "da tabela",
};
const placeOf = (name = "") => PLACES[name] ?? "do trecho";

const spoken = (latex: string): string => {
  if (latex.includes("\\placeholder")) return "espaço para preencher";
  const text = describeMath(plainLatex(latex)) ?? "";
  // Uma função sozinha, sem o argumento.
  return text.replace(/ de$/, "");
};

/** O que saiu de `before` para virar `after`. */
function removed(before: string, after: string): string {
  let start = 0;
  while (start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  return before.slice(start, before.length - end);
}

interface Situation {
  /** A conta antes e depois da última tecla. */
  before: string;
  after: string;
  /** O que está selecionado e o pedaço logo antes do cursor. */
  selected: string;
  atCursor: string;
}

/** O aviso do editor, em português. Dele só se aproveita o tipo e o lugar. */
export function translateNotice(notice: string, now: Situation): string {
  const left = [...notice.matchAll(/out of ([\w -]+);/g)].map(
    ([, place]) => `saiu ${placeOf(place)}`,
  );
  if (/^\s*deleted/.test(notice)) return `apagado ${spoken(removed(now.before, now.after))}`.trim();
  if (/^\s*selected/.test(notice)) return `selecionado: ${spoken(now.selected)}`;
  const start = /start of ([\w -]+):/.exec(notice);
  const end = /; end of ([\w -]+)/.exec(notice);
  return [
    ...left,
    start ? `início ${placeOf(start[1]?.trim())}` : spoken(now.atCursor),
    end ? `fim ${placeOf(end[1]?.trim())}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Mantém o nome e os avisos em português. Devolve como atualizar o nome e como desligar tudo. */
export function speakPortuguese(field: MathfieldElement) {
  const inside = field.shadowRoot;
  const focused = inside?.querySelector('[part="keyboard-sink"]');
  const region = inside?.querySelector('[role="status"]');
  let name = "";
  let value = field.value;
  let written = "";

  const rename = () => {
    if (focused && focused.getAttribute("aria-label") !== name) {
      focused.setAttribute("aria-label", name);
    }
  };
  const names = new MutationObserver(rename);
  if (focused) names.observe(focused, { attributeFilter: ["aria-label"] });

  const notices = new MutationObserver(() => {
    const notice = region?.textContent ?? "";
    if (!region || notice === written || !notice.trim()) return;
    const now = {
      before: value,
      after: field.value,
      selected: field.getValue(field.selection, "latex"),
      // Uma letra, ou a fração inteira de que o cursor acabou de sair.
      atCursor: field.getElementInfo(field.position)?.latex ?? "",
    };
    // O editor varia os espaços do fim para que um aviso repetido seja lido de novo.
    written = translateNotice(notice, now) + notice.slice(notice.trimEnd().length);
    region.textContent = written;
    value = field.value;
  });
  if (region) notices.observe(region, { childList: true, characterData: true, subtree: true });

  return {
    /** Chamado quando a conta ou o rótulo muda. */
    update(label: string) {
      const content = spoken(field.value);
      name = content ? `${label}: ${content}` : label;
      rename();
      // Um aviso de apagar chega na mesma tecla, e ainda precisa da conta anterior.
      queueMicrotask(() => (value = field.value));
    },
    stop() {
      names.disconnect();
      notices.disconnect();
    },
  };
}
