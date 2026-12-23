import { Text, View } from "@react-pdf/renderer";
import type { PhrasingContent, RootContent } from "mdast";
import { Fragment, type ReactNode } from "react";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { expandDisplayMath } from "../math/displayMath";
import { COLORS } from "../theme";
import { BOLD, drawable, ITALIC, MONO } from "./fonts";
import { PdfMath } from "./PdfMath";

const parser = unified().use(remarkParse).use(remarkMath);

/** Largura de um espaço em Arimo 10 pt. */
const WORD_SPACE = 2.8;
/** Mais longa que isto, uma palavra pode não caber em uma linha, como um endereço da internet. */
const LONG_WORD = 40;
/** Um endereço quebra depois de uma barra ou hífen; sem eles, a cada 30 letras. */
const PIECES = /[^/?&=-]{0,30}[/?&=-]+|[^/?&=-]{1,30}/gu;

type Style = { fontFamily?: string[] };

/**
 * Palavra a palavra, para que fórmulas e texto quebrem juntos na mesma linha. Em um <Text> só, o
 * react-pdf também partiria uma palavra onde ela troca de fonte, como em Šolín.
 */
function words(text: string, style: Style = {}, space = WORD_SPACE): ReactNode[] {
  const parts = (drawable(text).match(/\s+|\S+/g) ?? []).flatMap((part) =>
    part.length > LONG_WORD ? (part.match(PIECES) ?? part) : part,
  );
  return parts.map((part, i) =>
    // O react-pdf apara espaços nas bordas de cada <Text>, daí os espaçadores.
    part.trim() === "" ? (
      <View key={i} style={{ width: space }} />
    ) : (
      <Text key={i} style={style}>
        {part}
      </Text>
    ),
  );
}

function inline(nodes: PhrasingContent[], style: Style = {}): ReactNode[] {
  return nodes.flatMap((node, i): ReactNode[] => {
    switch (node.type) {
      case "text":
        return [<Fragment key={i}>{words(node.value, style)}</Fragment>];
      case "inlineMath":
        return [<PdfMath key={i} latex={node.value} />];
      case "inlineCode":
        return [
          <Text key={i} style={{ fontFamily: MONO }}>
            {drawable(node.value)}
          </Text>,
        ];
      case "break":
        return [<View key={i} style={{ width: "100%" }} />];
      case "strong":
        return [<Fragment key={i}>{inline(node.children, { fontFamily: BOLD })}</Fragment>];
      case "emphasis":
        return [<Fragment key={i}>{inline(node.children, { fontFamily: ITALIC })}</Fragment>];
      default:
        return "children" in node ? [<Fragment key={i}>{inline(node.children, style)}</Fragment>] : [];
    }
  });
}

const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center" } as const;

interface TextLineProps {
  children: string;
  fontSize: number;
  style?: Style & { justifyContent?: "center"; marginTop?: number; marginBottom?: number };
}

/** Texto simples escrito pela pessoa: um título, uma legenda ou um valor. */
export const TextLine = ({ children, fontSize, style = {} }: TextLineProps) => (
  <View style={{ ...row, fontSize, lineHeight: 1.4, ...style }}>
    {words(children, {}, (WORD_SPACE * fontSize) / 10)}
  </View>
);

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
          {inline(node.children, { fontFamily: BOLD })}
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
        <Text key={key} style={{ fontFamily: MONO, marginBottom: 6 }}>
          {drawable(node.value)}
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
