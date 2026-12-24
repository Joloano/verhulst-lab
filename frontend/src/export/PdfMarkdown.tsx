import { Text, View } from "@react-pdf/renderer";
import type { PhrasingContent, RootContent } from "mdast";
import type { ReactNode } from "react";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { expandDisplayMath } from "../math/displayMath";
import { COLORS } from "../theme";
import { BOLD, drawable, ITALIC, MONO } from "./fonts";
import { PdfMath, type TextSetting } from "./PdfMath";

const parser = unified().use(remarkParse).use(remarkMath);

/** Largura de um espaço na Arimo, em relação ao tamanho da letra. */
const SPACE = 0.278;
/** Mais longa que isto, uma palavra pode não caber em uma linha, como um endereço da internet. */
const LONG_WORD = 40;
/** Um endereço quebra depois de uma barra ou hífen; sem eles, a cada 30 letras. */
const PARTS = /[^/?&=-]{0,30}[/?&=-]+|[^/?&=-]{1,30}/gu;

type Style = { fontFamily?: string[] };
type Piece = { text: string; style: Style } | { latex: string };
/** Onde a linha pode quebrar: em um espaço, no meio de uma palavra longa ou à força. */
type Gap = "space" | "cut" | "break";
type Content = readonly (Piece | Gap)[];

/**
 * Palavra a palavra, para que fórmulas e texto quebrem juntos na mesma linha. Em um <Text> só, o
 * react-pdf também partiria uma palavra onde ela troca de fonte, como em Šolín.
 */
function words(text: string, style: Style = {}): Content {
  return (drawable(text).match(/\s+|\S+/g) ?? []).flatMap((word): Content => {
    if (word.trim() === "") return ["space"];
    const parts = word.length > LONG_WORD ? (word.match(PARTS) ?? [word]) : [word];
    return parts.flatMap((part, i): Content => {
      const piece = { text: part, style };
      return i === 0 ? [piece] : ["cut", piece];
    });
  });
}

function inline(nodes: PhrasingContent[], style: Style = {}): Content {
  return nodes.flatMap((node): Content => {
    switch (node.type) {
      case "text":
        return words(node.value, style);
      case "inlineMath":
        return [{ latex: node.value }];
      case "inlineCode":
        return [{ text: drawable(node.value), style: { fontFamily: MONO } }];
      case "break":
        return ["break"];
      case "strong":
        return inline(node.children, { fontFamily: BOLD });
      case "emphasis":
        return inline(node.children, { fontFamily: ITALIC });
      default:
        return "children" in node ? inline(node.children, style) : [];
    }
  });
}

/** O que a linha não separa: sem espaço no meio, a vírgula acompanha a fórmula. */
interface Unit {
  /** Vazio em uma quebra forçada. */
  pieces: Piece[];
  hasSpaceAfter: boolean;
}

function unitsOf(content: Content): Unit[] {
  const units: Unit[] = [];
  let pieces: Piece[] = [];
  const close = (hasSpaceAfter = false) => {
    if (pieces.length > 0) units.push({ pieces, hasSpaceAfter });
    pieces = [];
  };
  for (const item of content) {
    if (typeof item === "object") {
      pieces.push(item);
      continue;
    }
    close(item === "space");
    if (item === "break") units.push({ pieces: [], hasSpaceAfter: false });
  }
  close();
  return units;
}

const row = { flexDirection: "row", alignItems: "baseline" } as const;

interface LineProps {
  content: Content;
  setting: TextSetting;
  style?: Style & { justifyContent?: "center"; marginTop?: number; marginBottom?: number };
}

/** Texto corrido. O espaço vai junto da palavra anterior: solto, ele abriria a linha seguinte. */
function Line({ content, setting, style = {} }: LineProps) {
  const { fontSize, lineHeight } = setting;
  const draw = (piece: Piece, key: number, spacing = {}) =>
    "latex" in piece ? (
      <PdfMath key={key} latex={piece.latex} {...setting} />
    ) : (
      <Text key={key} wrap={false} style={{ ...piece.style, ...spacing }}>
        {piece.text}
      </Text>
    );
  return (
    <View style={{ ...row, flexWrap: "wrap", fontSize, lineHeight, ...style }}>
      {unitsOf(content).map(({ pieces, hasSpaceAfter }, i) => {
        const [first] = pieces;
        if (!first) return <View key={i} style={{ width: "100%" }} />;
        const spacing = { marginRight: hasSpaceAfter ? SPACE * fontSize : 0 };
        // Uma palavra só, que é quase tudo, dispensa a caixa: em um texto longo, ela pesaria.
        if (pieces.length === 1 && "text" in first) return draw(first, i, spacing);
        return (
          <View key={i} wrap={false} style={{ ...row, ...spacing }}>
            {pieces.map((piece, j) => draw(piece, j))}
          </View>
        );
      })}
    </View>
  );
}

interface TextLineProps extends Pick<LineProps, "style"> {
  children: string;
  fontSize: number;
}

/** Texto simples escrito pela pessoa: um título, uma legenda ou um valor. */
export const TextLine = ({ children, fontSize, style = {} }: TextLineProps) => (
  <Line
    content={words(children)}
    setting={{ fontSize, lineHeight: 1.4, width: Infinity }}
    style={style}
  />
);

/** Recuo dos itens de uma lista e de uma citação. */
const ITEM = 18;
const QUOTE = 10;

function blocks(nodes: readonly RootContent[], setting: TextSetting): ReactNode[] {
  const narrower = (indent: number) => ({ ...setting, width: setting.width - indent });
  return nodes.map((node, key) => {
    switch (node.type) {
      case "paragraph":
        return (
          <Line
            key={key}
            content={inline(node.children)}
            setting={setting}
            style={{ marginBottom: 6 }}
          />
        );
      case "heading":
        return (
          <Line
            key={key}
            content={inline(node.children, { fontFamily: BOLD })}
            setting={{ ...setting, fontSize: 11 }}
            style={{ marginTop: 6, marginBottom: 4 }}
          />
        );
      case "math":
        return (
          <View key={key} style={{ marginVertical: 6 }}>
            <PdfMath latex={node.value} display {...setting} />
          </View>
        );
      case "code":
        return (
          <Text key={key} style={{ fontFamily: MONO, marginBottom: 6 }}>
            {drawable(node.value)}
          </Text>
        );
      case "list":
        return (
          <View key={key} style={{ marginBottom: 6 }}>
            {node.children.map((item, i) => (
              <View key={i} style={row}>
                <Text style={{ width: ITEM }}>
                  {node.ordered ? `${(node.start ?? 1) + i}.` : "-"}
                </Text>
                <View style={{ flex: 1 }}>{blocks(item.children, narrower(ITEM))}</View>
              </View>
            ))}
          </View>
        );
      case "blockquote":
        return (
          <View
            key={key}
            style={{ borderLeft: `2 solid ${COLORS.border}`, paddingLeft: QUOTE - 2 }}
          >
            {blocks(node.children, narrower(QUOTE))}
          </View>
        );
      case "thematicBreak":
        return (
          <View
            key={key}
            style={{ borderTop: `1 solid ${COLORS.border}`, marginVertical: 6 }}
          />
        );
      default:
        return null;
    }
  });
}

export function PdfMarkdown({ source, setting }: { source: string; setting: TextSetting }) {
  const { fontSize, lineHeight } = setting;
  return (
    <View style={{ fontSize, lineHeight }}>
      {blocks(parser.parse(expandDisplayMath(source)).children, setting)}
    </View>
  );
}
