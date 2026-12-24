import { describe, expect, it } from "vitest";

import { PRESETS } from "../lab/presets";
import { LESSONS } from "../learn/content";
import { PROBLEMS } from "../problems/catalog";
import { describeMath } from "./speech";

const raw = String.raw;

describe("fórmula em palavras", () => {
  it.each([
    [
      raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
      "derivada de P em relação a t igual a r P vezes abre parênteses 1 menos P sobre K fecha parênteses",
    ],
    [
      raw`P(t)=\frac{K}{1+9e^{-rt}}`,
      "P de t igual a fração K sobre 1 mais 9 vezes e elevado a menos r t, fim da fração",
    ],
    [
      raw`\frac{d^{2}x}{dt^2}+\omega^2x=0`,
      "segunda derivada de x em relação a t mais ômega ao quadrado x igual a 0",
    ],
    [
      raw`\frac{\partial u}{\partial t}=\alpha\frac{\partial^2 u}{\partial x^2}`,
      "derivada parcial de u em relação a t igual a alfa vezes segunda derivada parcial de u em relação a x",
    ],
    [
      raw`\frac{d}{dx}\left(ye^{2x}\right)=x`,
      "derivada em relação a x de abre parênteses y vezes e elevado a 2 x fecha parênteses igual a x",
    ],
    [raw`\frac{LdI}{dt}+RI=E`, "L vezes derivada de I em relação a t mais R I igual a E"],
    [raw`\frac{d^4y}{dx^4}`, "derivada de ordem 4 de y em relação a x"],
    [raw`\frac{a+db}{dc}`, "fração a mais d b sobre d c, fim da fração"],
    [raw`x''+\dot{x}=0{,}5`, "x duas linhas mais x ponto igual a 0,5"],
    [raw`\int\frac{dP}{P}=\int r\,dt`, "integral de d P sobre P igual a integral de r d t"],
    [
      raw`\int_0^{t} e^{-rt}\,dt`,
      "integral de 0 até t, de e elevado a menos r t, fim do expoente, d t",
    ],
    [raw`\ln|P|=rt+C`, "logaritmo natural de módulo de P igual a r t mais C"],
    [
      raw`\left|\frac{P}{K-P}\right|^2`,
      "módulo de fração P sobre K menos P, fim da fração, fim do módulo, ao quadrado",
    ],
    [
      raw`\operatorname{sen}^2(2t)+\cos t`,
      "seno ao quadrado de abre parênteses 2 t fecha parênteses mais cosseno de t",
    ],
    [
      raw`u(x,t)=\sum_{n=1}^{\infty} b_n\sin\frac{n\pi x}{L}`,
      "u de x e t igual a soma, com n de 1 até infinito, de b índice n vezes seno de n pi x sobre L",
    ],
    [
      raw`b_n=\frac{2}{L}\int_0^L f(x)\,dx`,
      "b índice n igual a 2 sobre L vezes integral de 0 até L, de f de x d x",
    ],
    [raw`\lim_{t\to\infty}P(t)=K`, "limite, com t tendendo a infinito, de P de t igual a K"],
    [
      raw`\begin{cases}x'=ax\\y'=-y\end{cases}`,
      "sistema, linha 1: x linha igual a a x; linha 2: y linha igual a menos y",
    ],
    [raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`, "matriz, linha 1: 1, 2; linha 2: 3, 4"],
    [raw`T_{\text{amb}}=20\,^{\circ}\text{C}`, "T índice amb igual a 20 graus C"],
    [raw`P_0\approx 12,5\%`, "P índice 0 aproximadamente igual a 12,5 por cento"],
    [raw`\Delta t\leq 10^{-3}`, "delta t menor ou igual a 10 elevado a menos 3"],
    [raw`\vec{v}=\bar{x}`, "vetor v igual a x barra"],
    [raw`f'(x)^2`, "f linha de x ao quadrado"],
    [raw`\frac{P}{K}^2`, "fração P sobre K, fim da fração, ao quadrado"],
    [raw`\frac{P}{}`, "fração P sobre espaço vazio, fim da fração"],
  ])("%s", (latex, spoken) => {
    expect(describeMath(latex)).toBe(spoken);
  });

  it.each([
    // Só pelo som, estas duplas seriam iguais.
    [raw`\sqrt{x}+1`, raw`\sqrt{x+1}`],
    [raw`e^{rt}+C`, raw`e^{rt+C}`],
    [raw`e^{r}t`, raw`e^{rt}`],
    [raw`\frac{a}{b}c`, raw`\frac{a}{bc}`],
    [raw`\frac{a+b}{c}`, raw`a+\frac{b}{c}`],
    [raw`\frac{a}{b+c}`, raw`\frac{a}{b}+c`],
    [raw`a_{n+1}`, raw`a_n+1`],
    [raw`|x+1|`, raw`|x|+1`],
    [raw`\ln(x+1)`, raw`\ln x+1`],
    [raw`r(1-P)`, raw`r1-P`],
    [raw`(a+b)^2`, raw`a+b^2`],
  ])("não confunde %s com %s", (one, other) => {
    expect(describeMath(one)).not.toBe(describeMath(other));
  });

  it("diz quando a letra é maiúscula só se a minúscula também aparece", () => {
    expect(describeMath("T(t)=20")).toBe("T maiúsculo de t igual a 20");
    expect(describeMath("P(t)=20")).toBe("P de t igual a 20");
    expect(describeMath(raw`k\neq K`)).toBe("k diferente de K maiúsculo");
  });

  it("não deixa comando nem símbolo solto nas fórmulas do sistema", () => {
    // No JSON, cada barra do LaTeX aparece dobrada.
    const texts = JSON.stringify([PRESETS.map(({ latex }) => `$${latex}$`), PROBLEMS, LESSONS]);
    const formulas = [...texts.matchAll(/\$\$?([^$]+)\$\$?/g)].map(
      ([, escaped = ""]) => JSON.parse(`"${escaped}"`) as string,
    );
    expect(formulas.length).toBeGreaterThan(200);
    for (const latex of formulas) {
      expect(describeMath(latex), latex).toMatch(/^[\p{L}\d ,;:.]+$/u);
    }
  });

  it("não descreve o que não é uma fórmula", () => {
    expect(describeMath(raw`\foo`)).toBeNull();
    expect(describeMath("")).toBe("");
  });
});
