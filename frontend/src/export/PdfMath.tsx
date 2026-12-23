import { G, Path, Rect, Svg, Text } from "@react-pdf/renderer";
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

interface Props {
  latex: string;
  display?: boolean;
  fontSize?: number;
  maxWidth?: number;
}

export function PdfMath({ latex, display = false, fontSize = 10, maxWidth = 500 }: Props) {
  const svg = latexToSvg(latex, display);
  if (!svg) return <Text style={{ fontFamily: MONO }}>{drawable(latex)}</Text>;
  const scale = Math.min(fontSize, maxWidth / svg.width);
  return (
    <Svg viewBox={svg.viewBox} width={svg.width * scale} height={svg.height * scale}>
      {(svg.root.children as LiteElement[]).map(convert)}
    </Svg>
  );
}
