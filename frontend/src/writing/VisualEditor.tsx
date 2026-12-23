import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Heading,
  Italic,
  List,
  ListOrdered,
  type LucideIcon,
  PenLine,
  Redo2,
  Sigma,
  Undo2,
} from "lucide-react";
import { useState } from "react";

import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { cleanLatex } from "../studio/steps";
import { HandwritingDialog } from "./HandwritingDialog";
import { BlockMath, InlineMath } from "./mathNodes";
import { docToMarkdown, markdownToDoc } from "./richMarkdown";

export interface VisualEditorProps {
  label: string;
  /** Markdown inicial. Troque a `key` para carregar outro. */
  initial: string;
  onChange: (markdown: string) => void;
  /** Área menor, para mensagens. */
  compact?: boolean;
}

/** Conta aberta para edição; `position` é `null` enquanto ela não está no texto. */
interface Draft {
  position: number | null;
  latex: string;
  display: boolean;
}

const isMath = (name: string) => name === "inlineMath" || name === "blockMath";

const toolClass =
  "inline-flex size-9 items-center justify-center rounded text-text hover:bg-surface-muted aria-pressed:bg-accent aria-pressed:text-surface disabled:text-muted disabled:opacity-60 pointer-coarse:size-11";

function Tool(props: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { icon: Icon, label, pressed, disabled, onClick } = props;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      // O foco fica no texto: quem digita logo depois de clicar não perde letras nem o negrito.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={toolClass}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}

export default function VisualEditor({ label, initial, onChange, compact = false }: VisualEditorProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [writing, setWriting] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3] },
        link: { openOnClick: false },
        strike: false,
        underline: false,
      }),
      InlineMath,
      BlockMath,
    ],
    content: markdownToDoc(initial),
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        class: `prose-notes px-3 py-2 outline-none ${compact ? "max-h-48 min-h-16 overflow-y-auto" : "min-h-36"}`,
      },
      handleClickOn: (_view, _pos, node, position) => {
        if (!isMath(node.type.name)) return false;
        const latex = String(node.attrs["latex"]);
        setDraft({ position, latex, display: node.type.name === "blockMath" });
        return true;
      },
    },
    onUpdate: ({ editor: current }) => onChange(docToMarkdown(current.getJSON())),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      heading: current.isActive("heading"),
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });

  function openNew(latex = "") {
    setDraft({ position: null, latex, display: false });
  }

  function save() {
    if (!draft) return;
    const latex = cleanLatex(draft.latex);
    const chain = editor.chain().focus();
    if (draft.position !== null) {
      const size = editor.state.doc.nodeAt(draft.position)?.nodeSize ?? 0;
      chain.deleteRange({ from: draft.position, to: draft.position + size });
    }
    if (latex) {
      const node = { type: draft.display ? "blockMath" : "inlineMath", attrs: { latex } };
      if (draft.position === null) chain.insertContent(node);
      else chain.insertContentAt(draft.position, node);
    }
    chain.run();
    setDraft(null);
  }

  return (
    <div className="rounded border border-control bg-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
      <div
        role="toolbar"
        aria-label={`Formatar ${label.toLowerCase()}`}
        className="flex flex-wrap items-center gap-0.5 border-b border-border p-1"
      >
        <Tool
          icon={Bold}
          label="Negrito"
          pressed={state.bold}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <Tool
          icon={Italic}
          label="Itálico"
          pressed={state.italic}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <Tool
          icon={Heading}
          label="Subtítulo"
          pressed={state.heading}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        />
        <Tool
          icon={List}
          label="Lista com marcadores"
          pressed={state.bullets}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        />
        <Tool
          icon={ListOrdered}
          label="Lista numerada"
          pressed={state.numbers}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        />
        <Tool
          icon={Undo2}
          label="Desfazer"
          disabled={!state.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <Tool
          icon={Redo2}
          label="Refazer"
          disabled={!state.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        />
        <Button size="sm" className="ml-1" onClick={() => openNew()}>
          <Sigma size={15} aria-hidden="true" />
          Inserir conta
        </Button>
        <Button size="sm" onClick={() => setWriting(true)}>
          <PenLine size={15} aria-hidden="true" />
          Conta à mão
        </Button>
      </div>
      {draft && (
        <div
          role="group"
          aria-label={draft.position === null ? "Nova conta" : "Editar conta"}
          className="space-y-2 border-b border-border bg-surface-muted p-3"
        >
          <MathField
            label="Conta"
            value={draft.latex}
            onChange={(latex) => setDraft({ ...draft, latex })}
            onEnter={save}
            autoFocus
            palette
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-accent"
              checked={draft.display}
              onChange={(event) => setDraft({ ...draft, display: event.target.checked })}
            />
            Em destaque, em uma linha só dela
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save}>
              {draft.position === null ? "Colocar no texto" : "Atualizar conta"}
            </Button>
            <Button size="sm" onClick={() => setDraft(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <EditorContent editor={editor} />
      {writing && (
        <HandwritingDialog
          purpose="step"
          onClose={() => setWriting(false)}
          onUse={(latex) => {
            setWriting(false);
            openNew(latex);
          }}
        />
      )}
    </div>
  );
}
