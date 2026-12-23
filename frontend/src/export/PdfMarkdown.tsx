import { Text, View } from "@react-pdf/renderer";
import type { PhrasingContent, RootContent } from "mdast";
import { Fragment, type ReactNode } from "react";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { expandDisplayMath } from "../math/displayMath";
import { COLORS } from "../theme";
import { PdfMath } from "./PdfMath";

const parser = unified().use(remarkParse).use(remarkMath);

// As fontes padrão do PDF só cobrem Latin-1; estes são os símbolos comuns em resoluções.
const SUBSTITUTIONS: Record<string, string> = {
  "→": "->", "⇒": "=>", "≈": "~", "≤": "<=", "≥": ">=", "≠": "!=", "−": "-", "∞": "infinito",
  "“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "…": "...", "•": "-",
  "Š": "S", "š": "s", "Ž": "Z", "ž": "z", "Č": "C", "č": "c", "∂": "d",
};

export function toLatin1(text: string): string {
  return text.replace(/[^\u0000-\u00ff]/g, (char) => SUBSTITUTIONS[char] ?? "?");
}

/** Largura de um espaço em Helvetica 10 pt. */
const WORD_SPACE = 2.8;

type Style = { fontFamily?: string };

function inline(nodes: PhrasingContent[], style: Style = {}): ReactNode[] {
  return nodes.flatMap((node, i): ReactNode[] => {
    switch (node.type) {
      case "text":
        // Palavra a palavra, para que fórmulas e texto quebrem juntos na mesma linha.
        // O react-pdf apara espaços nas bordas de cada <Text>, daí os espaçadores.
        return (toLatin1(node.value).match(/\s+|\S+/g) ?? []).map((part, j) =>
          part.trim() === "" ? (
            <View key={`${i}-${j}`} style={{ width: WORD_SPACE }} />
          ) : (
            <Text key={`${i}-${j}`} style={style}>
              {part}
            </Text>
          ),
        );
      case "inlineMath":
        return [<PdfMath key={i} latex={node.value} />];
      case "inlineCode":
        return [
          <Text key={i} style={{ fontFamily: "Courier" }}>
            {toLatin1(node.value)}
          </Text>,
        ];
      case "break":
        return [<View key={i} style={{ width: "100%" }} />];
      case "strong":
        return [<Fragment key={i}>{inline(node.children, { fontFamily: "Helvetica-Bold" })}</Fragment>];
      case "emphasis":
        return [
          <Fragment key={i}>{inline(node.children, { fontFamily: "Helvetica-Oblique" })}</Fragment>,
        ];
      default:
        return "children" in node ? [<Fragment key={i}>{inline(node.children, style)}</Fragment>] : [];
    }
  });
}

const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center" } as const;

function block(node: RootContent, key: number): ReactNode {
  switch (node.type) {
    case "paragraph":
      return (
        <View key={key} style={{ ...row, marginBottom: 6 }}>
          {inline(node.children)}
        </View>
      );
    case "heading":
      return (
        <View key={key} style={{ ...row, marginTop: 6, marginBottom: 4, fontSize: 11 }}>
          {inline(node.children, { fontFamily: "Helvetica-Bold" })}
        </View>
      );
    case "math":
      return (
        <View key={key} style={{ marginVertical: 6 }}>
          <PdfMath latex={node.value} display fontSize={11} />
        </View>
      );
    case "code":
      return (
        <Text key={key} style={{ fontFamily: "Courier", marginBottom: 6 }}>
          {toLatin1(node.value)}
        </Text>
      );
    case "list":
      return (
        <View key={key} style={{ marginBottom: 6 }}>
          {node.children.map((item, i) => (
            <View key={i} style={{ flexDirection: "row" }}>
              <Text style={{ width: 18 }}>
                {node.ordered ? `${(node.start ?? 1) + i}.` : "-"}
              </Text>
              <View style={{ flex: 1 }}>{item.children.map(block)}</View>
            </View>
          ))}
        </View>
      );
    case "blockquote":
      return (
        <View key={key} style={{ borderLeft: `2 solid ${COLORS.border}`, paddingLeft: 8 }}>
          {node.children.map(block)}
        </View>
      );
    case "thematicBreak":
      return <View key={key} style={{ borderTop: `1 solid ${COLORS.border}`, marginVertical: 6 }} />;
    default:
      return null;
  }
}

export function PdfMarkdown({ source }: { source: string }) {
  return <View>{parser.parse(expandDisplayMath(source)).children.map(block)}</View>;
}
