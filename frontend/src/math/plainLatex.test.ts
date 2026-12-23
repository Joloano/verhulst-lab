// @vitest-environment node
import { describe, expect, it } from "vitest";

import { markdownToLatex } from "../notebook/latex";
import { cleanLatex } from "../studio/steps";
import { latexToSvg } from "./latex";
import { plainLatex } from "./plainLatex";

const raw = String.raw;

describe("comandos próprios do editor de contas", () => {
  it.each([
    // O que o editor devolvia para `dP/dt=rP`, `y''=-4y`, `2ee`, `kdx` e `30deg`.
    [raw`\frac{dP}{\differentialD t}=rP`, raw`\frac{dP}{dt}=rP`],
    [raw`y^{\doubleprime}=-4y`, "y''=-4y"],
    [raw`2\exponentialE^{t}`, "2e^{t}"],
    [raw`\int f\differentialD x`, raw`\int fdx`],
    [raw`30\degree`, raw`30^{\circ}`],
    // Um comando logo antes não pode engolir a letra; um comando no lugar mantém o espaço.
    [raw`\alpha\differentialD t`, raw`\alpha dt`],
    [raw`x\larr y`, raw`x\leftarrow y`],
    [raw`\operatorname{\mathrm{tg}}\left(t\right)`, raw`\operatorname{tg}\left(t\right)`],
    [raw`\sen x+\tg^2x`, raw`\operatorname{sen}x+\operatorname{tg}^2x`],
    // LaTeX comum passa intacto.
    [raw`\frac{d^{2}x}{dt^{2}}+\delta x=\exp t`, raw`\frac{d^{2}x}{dt^{2}}+\delta x=\exp t`],
  ])("%s", (own, plain) => {
    expect(plainLatex(own)).toBe(plain);
    expect(plainLatex(plain)).toBe(plain);
    expect(latexToSvg(own), own).not.toBeNull();
    expect(latexToSvg(own)?.markup).toBe(latexToSvg(plain)?.markup);
  });

  it("some do que é guardado e do artigo exportado, inclusive no texto salvo antes", () => {
    expect(cleanLatex(raw`\frac{\differentialD y}{\placeholder{}}`)).toBe(raw`\frac{dy}{{}}`);
    const saved = raw`Como $\exponentialE^{x}$ é a própria derivada:

$$\frac{\differentialD y}{\differentialD x}=y$$`;
    expect(markdownToLatex(saved)).toBe(
      "Como $e^{x}$ é a própria derivada:\n\n\\[\n\\frac{dy}{dx}=y\n\\]",
    );
  });
});
