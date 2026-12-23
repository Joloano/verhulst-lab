/**
 * Gera `src/assets/math-backdrop.svg`, as contas a giz do quadro de fundo.
 * Uso: npm run backdrop. É estático para que o login não precise carregar o MathJax.
 */
import { writeFileSync } from "node:fs";

import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";

// Contas reais dos modelos do sistema, na ordem em que se resolvem no caderno.
const ROWS = [
  [
    String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
    String.raw`\int\frac{dP}{P\left(1-\frac{P}{K}\right)}=\int r\,dt`,
    String.raw`\frac{1}{P}+\frac{1}{K-P}=\frac{K}{P(K-P)}`,
    String.raw`\ln\left|\frac{P}{K-P}\right|=rt+C`,
  ],
  [
    String.raw`P(t)=\frac{K}{1+\frac{K-P_0}{P_0}e^{-rt}}`,
    String.raw`\lim_{t\to\infty}P(t)=K`,
    String.raw`P^{*}=\frac{K}{2}\left(1\pm\sqrt{1-\frac{4h}{rK}}\right)`,
    String.raw`h_c=\frac{rK}{4}`,
  ],
  [
    String.raw`\frac{d^2P}{dt^2}=r\left(1-\frac{2P}{K}\right)\frac{dP}{dt}`,
    String.raw`P=\frac{K}{2}\Rightarrow\frac{dP}{dt}=\frac{rK}{4}`,
    String.raw`y_{n+1}=y_n+\Delta t\,f(t_n,y_n)`,
    String.raw`f'(K)=-r<0`,
  ],
  [
    String.raw`y_{n+1}=y_n+\frac{\Delta t}{6}\left(k_1+2k_2+2k_3+k_4\right)`,
    String.raw`k_2=f\!\left(t_n+\tfrac{\Delta t}{2},\,y_n+\tfrac{\Delta t}{2}k_1\right)`,
    String.raw`t^{*}=\frac{1}{r}\ln\frac{K-P_0}{P_0}`,
  ],
  [
    String.raw`\frac{dP}{dt}=rP\ln\frac{K}{P}`,
    String.raw`P(t)=K\left(\frac{P_0}{K}\right)^{e^{-rt}}`,
    String.raw`u=\frac{1}{P}\;\Rightarrow\;u'=-ru+\frac{r}{K}`,
    String.raw`\frac{dy}{dx}+p(x)\,y=q(x)`,
  ],
  [
    String.raw`\mu(x)=e^{\int p(x)\,dx}`,
    String.raw`\frac{1}{2\pi}\int_0^{2\pi}\frac{d\theta}{1+a\sin\theta}=\frac{1}{\sqrt{1-a^2}}`,
    String.raw`e^{x}=\sum_{n=0}^{\infty}\frac{x^n}{n!}`,
    String.raw`\int\frac{du}{u}=\ln|u|+C`,
  ],
];

const CHALK = "#F4F1E4";
const YELLOW = "#F2D06B";
const CORAL = "#F0A58F";

/** Esboços a giz, desenhados com as funções reais dos modelos. */
function sketch(f, xs, color, extra) {
  const values = xs.map(f);
  const top = Math.max(...values);
  const d = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${(14 + (i / (xs.length - 1)) * 190).toFixed(1)} ${(112 - (v / top) * 84).toFixed(1)}`,
    )
    .join("");
  return {
    w: 215,
    h: 128,
    markup:
      `<g fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">` +
      `<path stroke="${CHALK}" d="M12 14V114H208M8 20L12 12L16 20M200 110L209 114L200 118"/>` +
      `<path stroke="${color}" stroke-width="3.2" d="${d}"/>${extra}</g>`,
  };
}
const steps = Array.from({ length: 41 }, (_, i) => i / 40);
const SKETCHES = {
  2: sketch(
    (s) => 1 / (1 + 9 * Math.exp(-10 * s)),
    steps,
    YELLOW,
    `<path stroke="${CORAL}" stroke-dasharray="7 7" d="M12 26H206"/>`,
  ),
  4: sketch(
    (s) => s * (1 - s),
    steps,
    CORAL,
    `<path stroke="${YELLOW}" stroke-dasharray="5 6" d="M109 28V112"/>`,
  ),
};

const WIDTH = 1500;
const ROW_HEIGHT = 170;
const SIZES = [25, 21, 28, 23];
const TILTS = [-3, 2, -1.5, 3, 1];

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const output = new SVG({ fontCache: "global" });
const page = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams"] }),
  OutputJax: output,
});

let count = 0;
const formulas = ROWS.flatMap((row, r) => {
  const items = row.map((latex) => {
    const root = adaptor.firstChild(page.convert(latex, { display: true }));
    const markup = adaptor.outerHTML(root);
    if (markup.includes("data-mjx-error")) throw new Error(`LaTeX inválido: ${latex}`);
    const viewBox = adaptor.getAttribute(root, "viewBox");
    const [, , w, h] = viewBox.split(" ").map(Number);
    const size = SIZES[count % SIZES.length];
    const tilt = TILTS[count % TILTS.length];
    count += 1;
    return {
      body: adaptor.innerHTML(root),
      viewBox,
      w: (w / 1000) * size,
      h: (h / 1000) * size,
      tilt,
    };
  });
  const drawing = SKETCHES[r];
  if (drawing) items.splice(1, 0, { ...drawing, tilt: 1 });
  const free = WIDTH - items.reduce((sum, item) => sum + item.w, 0);
  if (free < 40 * items.length) throw new Error(`A linha ${r + 1} não cabe no ladrilho`);
  const gap = free / items.length;
  // Linhas alternadas começam recuadas, para não formar colunas.
  let x = r % 2 === 0 ? gap * 0.3 : gap * 0.7;
  return items.map((item, i) => {
    const y = r * ROW_HEIGHT + (ROW_HEIGHT - item.h) / 2 + (i % 2 === 0 ? -16 : 16);
    const [cx, cy] = [x + item.w / 2, y + item.h / 2];
    const content = item.markup
      ? `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${item.markup}</g>`
      : `<svg x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${item.w.toFixed(1)}" ` +
        `height="${item.h.toFixed(1)}" viewBox="${item.viewBox}">${item.body}</svg>`;
    const svg = `<g transform="rotate(${item.tilt} ${cx.toFixed(1)} ${cy.toFixed(1)})">${content}</g>`;
    x += item.w + gap;
    return svg;
  });
});

// Giz: a borda treme um pouco e o traço falha onde o quadro é mais áspero.
const CHALK_FILTER =
  `<filter id="giz" x="0" y="0" width="100%" height="100%">` +
  `<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="grao"/>` +
  `<feDisplacementMap in="SourceGraphic" in2="grao" scale="2.2" result="traco"/>` +
  `<feColorMatrix in="grao" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 -3.4 2.5" result="falhas"/>` +
  `<feComposite in="traco" in2="falhas" operator="in"/></filter>` +
  // Marcas de apagador, largas e quase invisíveis.
  `<filter id="po" x="0" y="0" width="100%" height="100%">` +
  `<feTurbulence type="fractalNoise" baseFrequency="0.002 0.011" numOctaves="3" seed="9" stitchTiles="stitch"/>` +
  `<feColorMatrix values="0 0 0 0 .96 0 0 0 0 .95 0 0 0 0 .89 .9 0 0 0 -.33"/></filter>`;

const glyphs = adaptor.outerHTML(output.fontCache.getCache());
const height = ROWS.length * ROW_HEIGHT;
const document = (
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
  `width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" color="${CHALK}">` +
  `${glyphs}${CHALK_FILTER}<rect width="100%" height="100%" filter="url(#po)" opacity="0.2"/>` +
  `<g filter="url(#giz)" opacity="0.62">${formulas.join("")}</g></svg>\n`
).replace(/ data-(?:mml-node|mjx-texclass|c|variant)="[^"]*"/g, "");
writeFileSync(new URL("../src/assets/math-backdrop.svg", import.meta.url), document);
console.log(`${count} contas, ${Math.round(document.length / 1024)} kB`);
