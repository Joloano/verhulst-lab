import {
  mergeAttributes,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";

import { MathView } from "../math/MathView";

function MathNodeView({ node, selected }: ReactNodeViewProps) {
  const display = node.type.name === "blockMath";
  return (
    <NodeViewWrapper
      as={display ? "div" : "span"}
      title="Clique para editar a conta"
      className={`cursor-pointer rounded hover:bg-surface-muted ${selected ? "outline-2 outline-accent" : ""}`}
    >
      <MathView latex={String(node.attrs["latex"])} display={display} />
    </NodeViewWrapper>
  );
}

const shared = {
  atom: true,
  selectable: true,
  addAttributes: () => ({ latex: { default: "" } }),
  addNodeView: () => ReactNodeViewRenderer(MathNodeView),
};

/** Conta no meio da frase. Digitar `$` não cria uma: em português, ele é dinheiro. */
export const InlineMath = Node.create({
  ...shared,
  name: "inlineMath",
  group: "inline",
  inline: true,
  parseHTML: () => [{ tag: "span[data-inline-math]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-inline-math": "" })],
});

/** Conta em destaque, na própria linha. */
export const BlockMath = Node.create({
  ...shared,
  name: "blockMath",
  group: "block",
  parseHTML: () => [{ tag: "div[data-block-math]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-block-math": "" })],
});
