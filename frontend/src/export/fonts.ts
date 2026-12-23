/**
 * Fontes embutidas nos PDFs, de licença livre. As que todo leitor de PDF já tem não trazem letras
 * gregas nem símbolos matemáticos, e revistas costumam exigir que as fontes venham no arquivo.
 *
 * A Arimo tem o desenho e as larguras da Helvetica e da Arial. O que falta nela, como ∇ e ∈, vem da
 * DejaVu Sans. O gerador escolhe a fonte letra por letra, na ordem da lista.
 */
import { Font } from "@react-pdf/renderer";

const files = import.meta.glob<string>(
  [
    "/node_modules/@fontsource/arimo/files/arimo-{latin,latin-ext,greek,vietnamese}-{400-normal,700-normal,400-italic}.woff",
    "/node_modules/@fontsource/dejavu-sans/files/dejavu-sans-latin-400-normal.woff",
  ],
  { query: "?url", import: "default", eager: true },
);

const registered = new Set<string>();
function family(name: string): string {
  if (registered.has(name)) return name;
  const url = Object.entries(files).find(([path]) => path.endsWith(`/${name}.woff`))?.[1];
  if (!url) throw new Error(`Fonte ausente: ${name}`);
  Font.register({ family: name, src: new URL(url, location.href).href });
  registered.add(name);
  return name;
}

const stack = (style: "400-normal" | "700-normal" | "400-italic"): string[] => [
  ...["latin", "latin-ext", "greek", "vietnamese"].map((script) => family(`arimo-${script}-${style}`)),
  family("dejavu-sans-latin-400-normal"),
];

export const SANS = stack("400-normal");
export const BOLD = stack("700-normal");
export const ITALIC = stack("400-italic");
export const MONO = ["Courier", ...SANS];

// Sem isto, o gerador hifeniza pelas regras do inglês.
Font.registerHyphenationCallback((word) => [word]);

/** Chame antes de montar um documento: `drawable` precisa saber o que cada fonte tem. */
export const loadFonts = () => Promise.all(SANS.map((fontFamily) => Font.load({ fontFamily })));

const isCovered = (code: number) =>
  SANS.some((fontFamily) => Font.getFont({ fontFamily })?.data?.hasGlyphForCodePoint(code));

/** O texto como ele pode ser desenhado: o que nenhuma fonte tem, como emojis, vira □. */
export const drawable = (text: string): string =>
  Array.from(
    text
      // Letra e acento em um caractere só, e sem marcas invisíveis.
      .normalize("NFC")
      .replace(/[\u200b-\u200d\ufe0e\ufe0f]/g, ""),
    (char) => (/\s/.test(char) || isCovered(char.codePointAt(0) ?? 0) ? char : "□"),
  ).join("");
