/** Converte entre o Markdown guardado no servidor e o documento do editor visual. */
import type { JSONContent } from "@tiptap/react";
import type { BlockContent, ListItem, PhrasingContent, Root, RootContent } from "mdast";
import { mathToMarkdown } from "mdast-util-math";
import { toMarkdown } from "mdast-util-to-markdown";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { expandDisplayMath } from "../math/displayMath";

type Mark = NonNullable<JSONContent["marks"]>[number];

const parser = unified().use(remarkParse).use(remarkMath);

export function markdownToDoc(source: string): JSONContent {
  const text = expandDisplayMath(source);
  /** O que o editor não representa, como HTML, fica visível como texto, sem se perder. */
  const raw = (node: RootContent | PhrasingContent) =>
    text.slice(node.position?.start.offset, node.position?.end.offset);

  const inline = (nodes: PhrasingContent[], marks: Mark[] = []): JSONContent[] =>
    nodes.flatMap((node): JSONContent[] => {
      const leaf = (value: string, extra: Mark[] = []): JSONContent[] =>
        value ? [{ type: "text", text: value, marks: [...marks, ...extra] }] : [];
      switch (node.type) {
        case "text":
          return leaf(node.value.replace(/\n/g, " "));
        case "strong":
          return inline(node.children, [...marks, { type: "bold" }]);
        case "emphasis":
          return inline(node.children, [...marks, { type: "italic" }]);
        case "link":
          return inline(node.children, [...marks, { type: "link", attrs: { href: node.url } }]);
        case "inlineCode":
          return leaf(node.value, [{ type: "code" }]);
        case "inlineMath":
          return [{ type: "inlineMath", attrs: { latex: node.value } }];
        case "break":
          return [{ type: "hardBreak" }];
        default:
          return leaf(raw(node));
      }
    });

  const block = (node: RootContent): JSONContent => {
    switch (node.type) {
      case "paragraph":
        return { type: "paragraph", content: inline(node.children) };
      case "heading":
        return { type: "heading", attrs: { level: 3 }, content: inline(node.children) };
      case "math":
        return { type: "blockMath", attrs: { latex: node.value } };
      case "blockquote":
        return { type: "blockquote", content: node.children.map(block) };
      case "thematicBreak":
        return { type: "horizontalRule" };
      case "code":
        return {
          type: "codeBlock",
          content: node.value ? [{ type: "text", text: node.value }] : [],
        };
      case "list":
        return {
          type: node.ordered ? "orderedList" : "bulletList",
          content: node.children.map((item) => ({
            type: "listItem",
            // O editor exige que todo item comece por um parágrafo.
            content: [
              ...(item.children[0]?.type === "paragraph" ? [] : [{ type: "paragraph" }]),
              ...item.children.map(block),
            ],
          })),
        };
      default:
        return { type: "paragraph", content: [{ type: "text", text: raw(node) }] };
    }
  };

  const content = (parser.parse(text) as Root).children.map(block);
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

/** Do mais externo ao mais interno; a ordem fixa evita marcas entrelaçadas. */
const NESTING = ["link", "bold", "italic"] as const;

function phrasing(nodes: JSONContent[] = []): PhrasingContent[] {
  const result: PhrasingContent[] = [];
  const wrap = (rest: JSONContent[], depth: number): PhrasingContent[] => {
    const mark = NESTING[depth];
    if (mark === undefined) return rest.flatMap(leaf);
    const output: PhrasingContent[] = [];
    const markOf = (node: JSONContent) => node.marks?.find((m) => m.type === mark);
    const same = (a?: Mark, b?: Mark) =>
      a?.type === b?.type && a?.attrs?.["href"] === b?.attrs?.["href"];
    for (let start = 0; start < rest.length;) {
      const current = markOf(rest[start] as JSONContent);
      let end = start + 1;
      while (end < rest.length && same(current, markOf(rest[end] as JSONContent))) end += 1;
      const children = wrap(rest.slice(start, end), depth + 1);
      if (!current) output.push(...children);
      else if (mark === "link") {
        output.push({ type: "link", url: String(current.attrs?.["href"] ?? ""), children });
      } else output.push({ type: mark === "bold" ? "strong" : "emphasis", children });
      start = end;
    }
    return output;
  };
  const leaf = (node: JSONContent): PhrasingContent[] => {
    if (node.type === "hardBreak") return [{ type: "break" }];
    if (node.type === "inlineMath") {
      const latex = String(node.attrs?.["latex"] ?? "").trim();
      return latex ? [{ type: "inlineMath", value: latex }] : [];
    }
    const value = node.text ?? "";
    if (node.marks?.some((m) => m.type === "code")) return [{ type: "inlineCode", value }];
    return value ? [{ type: "text", value }] : [];
  };
  result.push(...wrap(nodes, 0));
  return result;
}

function blocks(nodes: JSONContent[] = []): RootContent[] {
  return nodes.flatMap((node): RootContent[] => {
    switch (node.type) {
      case "paragraph": {
        const children = phrasing(node.content);
        return children.length > 0 ? [{ type: "paragraph", children }] : [];
      }
      case "heading":
        return [{ type: "heading", depth: 3, children: phrasing(node.content) }];
      case "blockMath": {
        const latex = String(node.attrs?.["latex"] ?? "").trim();
        return latex ? [{ type: "math", value: latex }] : [];
      }
      case "blockquote":
        return [{ type: "blockquote", children: blocks(node.content) as BlockContent[] }];
      case "horizontalRule":
        return [{ type: "thematicBreak" }];
      case "codeBlock":
        return [{ type: "code", value: node.content?.map((n) => n.text ?? "").join("") ?? "" }];
      case "bulletList":
      case "orderedList":
        return [
          {
            type: "list",
            ordered: node.type === "orderedList",
            spread: false,
            children: (node.content ?? []).map(
              (item): ListItem => ({
                type: "listItem",
                spread: false,
                children: blocks(item.content) as BlockContent[],
              }),
            ),
          },
        ];
      default:
        return [];
    }
  });
}

export const docToMarkdown = (doc: JSONContent): string =>
  toMarkdown({ type: "root", children: blocks(doc.content) }, { extensions: [mathToMarkdown()] })
    // O editor de texto fecha toda saída com uma quebra de linha.
    .trimEnd();
