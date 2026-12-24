import { type LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { STATE } from "mathjax-full/js/core/MathItem.js";
import type { MmlNode } from "mathjax-full/js/core/MmlTree/MmlNode.js";
import { SVG } from "mathjax-full/js/output/svg.js";

import { plainLatex } from "./plainLatex";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

// Só `base` e `ams`: sem `html`/`require`, o LaTeX do usuário não cria links nem atributos.
const mathDocument = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams"] }),
  OutputJax: new SVG({ fontCache: "none" }),
});

export interface MathSvg {
  markup: string;
  root: LiteElement;
  /** Dimensões em em; 1 em = 1000 unidades do viewBox. */
  width: number;
  height: number;
  /** Parte da altura que fica abaixo da linha de base. */
  depth: number;
  viewBox: string;
}

/** `null` quando o MathJax não entende o LaTeX. */
export function latexToSvg(latex: string, display = true): MathSvg | null {
  const container = mathDocument.convert(plainLatex(latex), { display }) as LiteElement;
  const root = adaptor.firstChild(container) as LiteElement;
  const markup = adaptor.outerHTML(root);
  if (markup.includes("data-mjx-error")) return null;
  const viewBox = String(root.attributes["viewBox"]);
  // O zero do viewBox é a linha de base.
  const [, top = 0, width = 0, height = 0] = viewBox.split(" ").map(Number);
  return {
    markup,
    root,
    width: width / 1000,
    height: height / 1000,
    depth: (height + top) / 1000,
    viewBox,
  };
}

/** A fórmula como árvore, para descrevê-la em palavras; `null` se o MathJax não a entende. */
export function latexToTree(latex: string): MmlNode | null {
  const tree = mathDocument.convert(plainLatex(latex), {
    display: true,
    end: STATE.CONVERT,
  }) as MmlNode;
  let isValid = true;
  tree.walkTree((node) => {
    if (node.kind === "merror") isValid = false;
  });
  return isValid ? tree : null;
}
