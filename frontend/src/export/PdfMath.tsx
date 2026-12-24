import { G, Path, Rect, Svg, Text, View } from "@react-pdf/renderer";
import { type LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import type { ReactNode } from "react";

import { latexToSvg } from "../math/latex";
import { COLORS } from "../theme";
import { drawable, MONO, SANS } from "./fonts";

/** Converte a árvore SVG do MathJax em primitivas do react-pdf, mantendo a fórmula vetorial. */
function convert(node: LiteElement, key: number): ReactNode {
  const attribute = (name: string) => {
    const value: unknown = node.attributes[name];
    return value === undefined ? undefined : String(value);
  };
  const transform = attribute("transform");
  const shared = transform === undefined ? {} : { transform };
  const children = node.children as (LiteElement | { value: string })[];
  switch (node.kind) {
    case "path":
      return <Path key={key} {...shared} d={attribute("d") ?? ""} fill={COLORS.text} />;
    case "rect":
      return (
        <Rect
          key={key}
          {...shared}
          x={attribute("x") ?? 0}
          y={attribute("y") ?? 0}
          width={attribute("width") ?? 0}
          height={attribute("height") ?? 0}
          fill={COLORS.text}
        />
      );
    case "text":
      return (
        <Text
          key={key}
          {...shared}
          x={0}
          y={0}
          fill={COLORS.text}
          style={{ fontSize: 884, fontFamily: SANS }}
        >
          {drawable(children.map((child) => ("value" in child ? child.value : "")).join(""))}
        </Text>
      );
    default:
      return (
        <G key={key} {...shared}>
          {children.map((child, i) => ("kind" in child ? convert(child as LiteElement, i) : null))}
        </G>
      );
  }
}

/** O texto em volta: tamanho da letra, entrelinha e largura da coluna, em pontos. */
export interface TextSetting {
  fontSize: number;
  lineHeight: number;
  width: number;
}

/** Quanto a Arimo sobe acima da linha de base, em relação ao tamanho da letra. */
const ASCENT = 0.905;
/** Altura do x na Arimo e no MathJax. Como na tela, a fórmula cresce até igualar os dois. */
const MATH_SIZE = 0.528 / 0.431;

interface Props extends TextSetting {
  latex: string;
  display?: boolean;
}

export function PdfMath({ latex, display = false, fontSize, lineHeight, width }: Props) {
  const svg = latexToSvg(latex, display);
  if (!svg) return <Text style={{ fontFamily: MONO }}>{drawable(latex)}</Text>;
  const scale = Math.min(fontSize * MATH_SIZE, width / svg.width);
  const depth = svg.depth * scale;
  const rise = svg.height * scale - depth;
  // O react-pdf deixa a folga da entrelinha toda embaixo da letra.
  const foot = (lineHeight - ASCENT) * fontSize;
  return (
    // Em linha e sem `height`: de outro jeito, o layout não mede o filho na primeira passada, e o
    // parágrafo sai mais baixo do que é.
    <View
      wrap={false}
      style={{
        flexDirection: "row",
        width: svg.width * scale,
        paddingBottom: Math.max(0, depth - foot),
      }}
    >
      {/* Um texto se alinha pelo pé da linha, e um bloco, pelo do primeiro filho. Este faz as duas
          linhas de base coincidirem. */}
      <View style={{ height: rise + foot }} />
      <Svg
        viewBox={svg.viewBox}
        width={svg.width * scale}
        height={svg.height * scale}
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        {(svg.root.children as LiteElement[]).map(convert)}
      </Svg>
    </View>
  );
}
