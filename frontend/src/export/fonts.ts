/**
 * Fontes embutidas nos PDFs, de licença livre. As que todo leitor de PDF já tem não trazem letras
 * gregas nem símbolos matemáticos, e revistas costumam exigir que as fontes venham no arquivo.
 *
 * A Arimo tem o desenho e as larguras da Helvetica e da Arial. O que falta nela, como ∇ e ∈, vem da
 * DejaVu Sans. O gerador escolhe a fonte letra por letra, na ordem da lista.
 */
import greekItalic from "@fontsource/arimo/files/arimo-greek-400-italic.woff?url";
import greek from "@fontsource/arimo/files/arimo-greek-400-normal.woff?url";
import greekBold from "@fontsource/arimo/files/arimo-greek-700-normal.woff?url";
import latinItalic from "@fontsource/arimo/files/arimo-latin-400-italic.woff?url";
import latin from "@fontsource/arimo/files/arimo-latin-400-normal.woff?url";
import latinBold from "@fontsource/arimo/files/arimo-latin-700-normal.woff?url";
import latinExtItalic from "@fontsource/arimo/files/arimo-latin-ext-400-italic.woff?url";
import latinExt from "@fontsource/arimo/files/arimo-latin-ext-400-normal.woff?url";
import latinExtBold from "@fontsource/arimo/files/arimo-latin-ext-700-normal.woff?url";
import vietnameseItalic from "@fontsource/arimo/files/arimo-vietnamese-400-italic.woff?url";
import vietnamese from "@fontsource/arimo/files/arimo-vietnamese-400-normal.woff?url";
import vietnameseBold from "@fontsource/arimo/files/arimo-vietnamese-700-normal.woff?url";
import dejavu from "@fontsource/dejavu-sans/files/dejavu-sans-latin-400-normal.woff?url";
import { Font } from "@react-pdf/renderer";

function register(family: string, url: string): string {
  Font.register({ family, src: new URL(url, location.href).href });
  return family;
}

const SYMBOLS = register("DejaVu Sans", dejavu);
/** A Arimo vem em um arquivo por alfabeto. */
const arimo = (style: string, files: string[]): string[] => [
  ...files.map((url, i) => register(`Arimo ${style} ${i}`, url)),
  SYMBOLS,
];

export const SANS = arimo("normal", [latin, latinExt, greek, vietnamese]);
export const BOLD = arimo("negrito", [latinBold, latinExtBold, greekBold, vietnameseBold]);
export const ITALIC = arimo("itálico", [latinItalic, latinExtItalic, greekItalic, vietnameseItalic]);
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
