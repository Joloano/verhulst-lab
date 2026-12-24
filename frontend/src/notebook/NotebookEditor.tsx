import { ArrowLeft, Check, Copy, FileCode, FileDown, Import, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import type { User } from "../api/classrooms";
import { ApiError } from "../api/client";
import { listMyGraphs } from "../api/graphs";
import {
  createNotebook,
  deleteNotebook,
  fetchFigure,
  fetchNotebook,
  listMySubmissions,
  markFeedbackRead,
  type Notebook,
  type NotebookContent,
  saveNotebook,
  type SectionId,
  sendFeedback,
} from "../api/notebooks";
import { downloadBlob, reportFilename } from "../export/report";
import { Markdown } from "../math/Markdown";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import { RichText } from "../writing/RichText";
import { Authorship } from "./Authorship";
import { ANONYMOUS, bylineOf } from "./authorship";
import { draftFromSubmission } from "./fromSubmission";
import { saveLabel, SaveNotice, SectionCounter } from "./SaveNotice";
import { citation, LIBRARY, SECTIONS, sortReferences, uncited } from "./structure";
import { useAutosave } from "./useAutosave";
import { copyKeys, oversized, workToMarkdown } from "./work";

/** Limites do servidor. */
const MAX_FIGURES = 20;
const MAX_REFERENCES = 80;

type Tab = SectionId | "authorship" | "figures" | "references" | "feedback";

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Falha ao ler a figura"));
    reader.readAsDataURL(blob);
  });
}

interface Props {
  user: User;
  initial: Notebook;
  /** O professor escreveu, e o autor ainda não abriu. */
  hasNewFeedback?: boolean;
  onFeedbackRead?: () => void;
  onBack: () => void;
  /** Continua em outro caderno, criado a partir deste. */
  onOpen: (notebook: Notebook) => void;
}

export function NotebookEditor(props: Props) {
  const { user, initial, hasNewFeedback = false, onFeedbackRead, onBack, onOpen } = props;
  const isAuthor = initial.author.id === user.id;
  const autosave = useAutosave(user.id, initial);
  const { work, change, state, pending: unsaved, flush } = autosave;
  const notebook: Notebook = { ...initial, ...work };
  const excess = oversized(work.content);
  const [tab, setTab] = useState<Tab>("introduction");
  const [textVersion, setTextVersion] = useState(0);
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const exporting = useAction();
  const saving = useAction();
  const { content } = notebook;
  const edit = (next: Partial<NotebookContent>) => change({ content: { ...content, ...next } });
  const section = SECTIONS.find(({ id }) => id === tab);
  const pending = uncited(content);

  /** O editor de texto só lê o conteúdo ao abrir. */
  const refreshText = () => setTextVersion((n) => n + 1);

  function leave() {
    void saving.run(async () => {
      if (!isAuthor || (await flush())) onBack();
      else setLeaving(true);
    });
  }

  function saveAsNew() {
    void saving.run(async () => {
      if (excess.length > 0) {
        throw new ApiError("Antes, reduza as partes que passaram do limite.", 422);
      }
      const title = `${work.title.slice(0, 290)} (cópia)`;
      const created = await createNotebook(title, notebook.classroom?.id ?? null).catch(
        (error: unknown) => {
          // Quem saiu da turma continua com o caderno, mas não começa outro nela.
          const isOut = error instanceof ApiError && [403, 404].includes(error.status);
          if (isOut) return createNotebook(title, null);
          throw error;
        },
      );
      const copy = await saveNotebook(created.id, { ...work, title, shared: false }, created.updated_at);
      autosave.release();
      notify("O seu texto agora está em um novo caderno.");
      onOpen(copy);
    });
  }

  function copyText() {
    void saving.run(async () => {
      try {
        await navigator.clipboard.writeText(workToMarkdown(work));
      } catch {
        throw new ApiError("O navegador não deixou copiar. Selecione o texto e copie à mão.", 0);
      }
      notify("Texto copiado.");
    });
  }

  function exportAs(format: "pdf" | "tex") {
    void exporting.run(async () => {
      if (isAuthor) await flush();
      const blobs = await Promise.all(
        content.figures.map((figure) => fetchFigure(notebook.id, figure.graph_id)),
      );
      const byline = anonymous ? ANONYMOUS : bylineOf(notebook);
      if (format === "pdf") {
        const { notebookToPdf } = await import("./pdf");
        const images = await Promise.all(blobs.map(toDataUrl));
        const file = await notebookToPdf(notebook, images, byline);
        downloadBlob(file, reportFilename(notebook.title, "pdf"));
        return;
      }
      const { figureName, notebookToLatex } = await import("./latex");
      const source = new Blob([notebookToLatex(notebook, byline)], { type: "application/x-tex" });
      downloadBlob(source, reportFilename(notebook.title, "tex"));
      blobs.forEach((blob, i) => downloadBlob(blob, figureName(i)));
    });
  }

  const tabs: { id: Tab; title: string; filled: boolean }[] = [
    {
      id: "authorship",
      title: "Autoria",
      filled: content.authors.length + content.advisors.length > 0,
    },
    ...SECTIONS.map(({ id, title }) => ({ id, title, filled: Boolean(content.sections[id]?.trim()) })),
    { id: "figures", title: "Figuras", filled: content.figures.length > 0 },
    { id: "references", title: "Referências", filled: content.references.length > 0 },
    { id: "feedback", title: "Devolutiva do professor", filled: notebook.feedback !== "" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-3 lg:p-4">
      <header className="flex flex-wrap items-center gap-2 border border-border bg-surface p-3">
        <Button disabled={saving.pending} onClick={leave}>
          <ArrowLeft size={16} aria-hidden="true" />
          Cadernos
        </Button>
        {isAuthor ? (
          <input
            aria-label="Título do trabalho"
            value={notebook.title}
            maxLength={300}
            onChange={(event) => event.target.value.trim() && change({ title: event.target.value })}
            className="h-9 min-w-full flex-1 rounded border border-border px-2 font-medium sm:min-w-56"
          />
        ) : (
          <h2 className="min-w-0 flex-1 font-semibold">
            {notebook.title} <span className="font-normal text-muted">de {notebook.author.name}</span>
          </h2>
        )}
        {isAuthor && (
          <span role="status" className="text-sm text-muted">
            {saveLabel(state, unsaved, excess.length > 0)}
          </span>
        )}
        <Button disabled={exporting.pending} onClick={() => exportAs("pdf")}>
          <FileDown size={16} aria-hidden="true" />
          {exporting.pending ? "Gerando…" : "Baixar PDF"}
        </Button>
        <Button disabled={exporting.pending} onClick={() => exportAs("tex")}>
          <FileCode size={16} aria-hidden="true" />
          Baixar LaTeX
        </Button>
        {isAuthor && (
          <Button aria-label="Excluir caderno" onClick={() => setRemoving(true)}>
            <Trash2 size={16} aria-hidden="true" />
          </Button>
        )}
        <div className="w-full empty:hidden">
          <FormError message={exporting.error} />
        </div>
        {isAuthor && !notebook.classroom && (
          <p className="w-full text-sm text-muted">
            Este caderno não está em nenhuma turma: só você o lê.
          </p>
        )}
        {isAuthor && notebook.classroom && (
          <label className="flex w-full items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-accent"
              checked={notebook.shared}
              onChange={(event) => change({ shared: event.target.checked })}
            />
            Deixar o professor de {notebook.classroom.title} ler e escrever uma devolutiva
          </label>
        )}
      </header>
      {isAuthor && (
        <SaveNotice
          state={state}
          oversized={excess}
          recovered={autosave.recovered}
          busy={saving.pending}
          error={saving.error}
          onRetry={() => void flush()}
          onCopy={copyText}
          onSaveAsNew={saveAsNew}
          onTakeTheirs={() => {
            autosave.takeTheirs();
            refreshText();
          }}
          onUndoRecovery={() => {
            autosave.undoRecovery();
            refreshText();
          }}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Partes do trabalho" className="self-start border border-border bg-surface">
          <ul>
            {tabs.map(({ id, title, filled }) => (
              <li key={id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  aria-current={id === tab}
                  onClick={() => setTab(id)}
                  className="flex w-full items-center gap-2 border-l-4 border-transparent px-3 py-2 text-left text-sm -outline-offset-2 hover:bg-surface-muted aria-[current=true]:border-accent aria-[current=true]:bg-surface-muted aria-[current=true]:font-medium"
                >
                  <span className="flex-1">{title}</span>
                  {id === "feedback" && hasNewFeedback ? (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs text-surface">
                      Nova
                    </span>
                  ) : (
                    filled && <Check size={14} aria-label="Preenchida" className="text-accent" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section
          aria-label={tabs.find(({ id }) => id === tab)?.title}
          className="min-w-0 space-y-3 border border-border bg-surface p-4"
        >
          {section && (
            <>
              <h2 className="text-lg font-semibold">{section.title}</h2>
              {isAuthor ? (
                <>
                  <p className="text-sm text-muted">{section.guide}</p>
                  {section.id === "development" && (
                    <Button onClick={() => setImporting(true)}>
                      <Import size={16} aria-hidden="true" />
                      Trazer uma solução minha
                    </Button>
                  )}
                  <RichText
                    key={`${section.id}:${textVersion}`}
                    label={section.title}
                    initial={content.sections[section.id] ?? ""}
                    onChange={(text) =>
                      edit({ sections: { ...content.sections, [section.id]: text } })
                    }
                  />
                  <SectionCounter length={content.sections[section.id]?.length ?? 0} />
                </>
              ) : content.sections[section.id] ? (
                <Markdown source={content.sections[section.id] ?? ""} />
              ) : (
                <p className="text-sm text-muted">Ainda em branco.</p>
              )}
            </>
          )}
          {tab === "authorship" && (
            <Authorship
              notebook={notebook}
              onChange={isAuthor ? edit : null}
              anonymous={anonymous}
              onAnonymous={setAnonymous}
            />
          )}
          {tab === "figures" && (
            <Figures
              titles={notebook.figure_titles}
              content={content}
              onChange={isAuthor ? edit : null}
            />
          )}
          {tab === "references" && (
            <References content={content} uncited={pending} onChange={isAuthor ? edit : null} />
          )}
          {tab === "feedback" && (
            <>
              <h2 className="text-lg font-semibold">Devolutiva do professor</h2>
              {/* Quem lê e não é o autor só pode ser o professor. */}
              {isAuthor ? (
                <ReceivedFeedback notebook={notebook} onRead={onFeedbackRead} />
              ) : (
                <FeedbackForm notebook={notebook} />
              )}
            </>
          )}
        </section>
      </div>

      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onChoose={(text) => {
            const before = content.sections.development?.trim();
            edit({
              sections: {
                ...content.sections,
                development: before ? `${before}\n\n${text}` : text,
              },
            });
            refreshText();
            setImporting(false);
          }}
        />
      )}
      {leaving && (
        <Dialog title="O texto ainda não foi salvo" onClose={() => setLeaving(false)}>
          <p className="mb-4 text-sm">
            As últimas mudanças não chegaram ao servidor. Elas estão guardadas neste navegador e
            voltam quando você abrir o caderno aqui de novo.
          </p>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => setLeaving(false)}>
              Continuar no caderno
            </Button>
            <Button onClick={onBack}>Sair mesmo assim</Button>
          </div>
        </Dialog>
      )}
      {removing && (
        <Dialog title="Excluir caderno" onClose={() => setRemoving(false)}>
          <p className="mb-4 text-sm">
            O texto de “{notebook.title}” será apagado e não poderá ser recuperado. As soluções
            publicadas continuam no Mural.
          </p>
          <FormError message={exporting.error} />
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={exporting.pending}
              onClick={() =>
                void exporting.run(async () => {
                  await deleteNotebook(notebook.id);
                  autosave.release();
                  for (const key of copyKeys(user.id, notebook.id)) localStorage.removeItem(key);
                  notify("Caderno excluído.");
                  onBack();
                })
              }
            >
              Excluir caderno
            </Button>
            <Button onClick={() => setRemoving(false)}>Cancelar</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

interface PartProps {
  content: NotebookContent;
  /** `null` para quem só lê. */
  onChange: ((next: Partial<NotebookContent>) => void) | null;
}

function Figures({ titles, content, onChange }: PartProps & { titles: Record<string, string> }) {
  const { data, error, loading, reload } = useResource(onChange && "graphs:mine", listMyGraphs);
  const { figures } = content;
  const used = new Set(figures.map((figure) => figure.graph_id));
  const available = (data ?? []).filter((graph) => !used.has(graph.id));
  // Recém-escolhida, a figura ainda não tem o nome guardado no caderno.
  const titleOf = (id: string) =>
    titles[id] ?? data?.find((graph) => graph.id === id)?.title ?? "Gráfico";
  return (
    <>
      <h2 className="text-lg font-semibold">Figuras</h2>
      <p className="text-sm text-muted">
        Entram nos resultados, numeradas nesta ordem. Mencione cada uma no texto, como em “a Figura 1
        mostra…”.
      </p>
      <ol className="space-y-2">
        {figures.map((figure, i) => (
          <li key={figure.graph_id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-full font-medium sm:w-56">
              Figura {i + 1}: {titleOf(figure.graph_id)}
            </span>
            {onChange ? (
              <>
                <input
                  aria-label={`Legenda da figura ${i + 1}`}
                  placeholder="Legenda: o que o leitor deve observar?"
                  maxLength={300}
                  value={figure.caption}
                  onChange={(event) =>
                    onChange({
                      figures: figures.map((f) =>
                        f === figure ? { ...f, caption: event.target.value } : f,
                      ),
                    })
                  }
                  className={`${inputClass} flex-1`}
                />
                <Button
                  size="sm"
                  aria-label={`Tirar a figura ${i + 1}`}
                  onClick={() => onChange({ figures: figures.filter((f) => f !== figure) })}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </>
            ) : (
              <span>{figure.caption}</span>
            )}
          </li>
        ))}
      </ol>
      {onChange && (
        <div className="space-y-2 border-t border-border pt-3 text-sm">
          <h3 className="font-medium">Meus gráficos salvos</h3>
          {loading && <Loading label="Carregando gráficos…" />}
          {error && <LoadError message={error} onRetry={reload} />}
          {data && available.length === 0 && (
            <p className="text-muted">
              Nenhum disponível. No Estúdio, use Salvar gráfico, e ele aparece aqui.
            </p>
          )}
          <ul className="space-y-1">
            {available.map((graph) => (
              <li key={graph.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{graph.title}</span>
                <Button
                  size="sm"
                  disabled={figures.length >= MAX_FIGURES}
                  onClick={() =>
                    onChange({ figures: [...figures, { graph_id: graph.id, caption: "" }] })
                  }
                >
                  <Plus size={14} aria-hidden="true" />
                  Usar<span className="sr-only"> {graph.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function References(props: PartProps & { uncited: string[] }) {
  const { content, uncited: missing, onChange } = props;
  const { references } = content;
  const isFull = references.length >= MAX_REFERENCES;
  const available = LIBRARY.filter((item) => !references.includes(item));

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get("reference") ?? "").trim();
    if (!text || references.includes(text)) return;
    onChange?.({ references: [...references, text] });
    form.reset();
  }

  return (
    <>
      <h2 className="text-lg font-semibold">Referências</h2>
      <ul className="space-y-3">
        {sortReferences(references).map((reference) => (
          <li key={reference} className="border-b border-border pb-2">
            <Markdown source={reference} />
            {missing.includes(reference) && (
              <p className="text-sm text-danger">Ainda não citada no texto.</p>
            )}
            {onChange && (
              <div className="mt-1 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void navigator.clipboard.writeText(citation(reference)).then(
                      () => notify(`Copiado: ${citation(reference)}`),
                      () => notify(`Cite assim: ${citation(reference)}`),
                    )
                  }
                >
                  <Copy size={14} aria-hidden="true" />
                  Copiar citação {citation(reference)}
                </Button>
                <Button
                  size="sm"
                  aria-label={`Tirar ${citation(reference)}`}
                  onClick={() => onChange({ references: references.filter((r) => r !== reference) })}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {references.length === 0 && (
        <p className="text-sm text-muted">Nenhuma referência ainda.</p>
      )}
      {onChange && isFull && (
        <p className="text-sm text-muted">
          O limite é de {MAX_REFERENCES} referências. Tire uma para incluir outra.
        </p>
      )}
      {onChange && !isFull && (
        <>
          {available.length > 0 && (
            <div className="space-y-2 border-t border-border pt-3 text-sm">
              <h3 className="font-medium">Bibliografia do projeto</h3>
              <ul className="space-y-2">
                {available.map((reference) => (
                  <li key={reference} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <Markdown source={reference} />
                    </div>
                    <Button
                      size="sm"
                      onClick={() => onChange({ references: [...references, reference] })}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Usar<span className="sr-only"> {citation(reference)}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form onSubmit={add} className="space-y-2 border-t border-border pt-3 text-sm">
            <label className="block">
              <span className="mb-1 block font-medium">Outra referência</span>
              <textarea
                name="reference"
                rows={2}
                maxLength={800}
                required
                placeholder="SOBRENOME, N. **Título**. Cidade: Editora, ano."
                className={inputClass}
              />
              <span className="mt-1 block text-muted">
                Ponha o título entre ** para destacá-lo.
              </span>
            </label>
            <Button type="submit">Adicionar</Button>
          </form>
        </>
      )}
    </>
  );
}

function FeedbackForm({ notebook }: { notebook: Notebook }) {
  const [text, setText] = useState(notebook.feedback);
  const { pending, error, run } = useAction();
  return (
    <>
      <textarea
        aria-label="Devolutiva"
        rows={8}
        maxLength={4000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="O que já está bom? O que falta para o leitor entender?"
        className={inputClass}
      />
      <FormError message={error} />
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          void run(async () => {
            await sendFeedback(notebook.id, text);
            notify("Devolutiva enviada.");
          })
        }
      >
        {pending ? "Enviando…" : "Enviar devolutiva"}
      </Button>
    </>
  );
}

/** Busca o texto de novo: o professor pode ter escrito com o caderno já aberto. */
function ReceivedFeedback(props: { notebook: Notebook; onRead: (() => void) | undefined }) {
  const { notebook, onRead } = props;
  const { data, error, reload } = useResource(`feedback:${notebook.id}`, () =>
    fetchNotebook(notebook.id),
  );
  const isNew = data?.feedback_unread ?? false;
  const { id } = notebook;
  useEffect(() => {
    // Se falhar, continua como nova e é marcada na próxima vez.
    if (isNew) markFeedbackRead(id).then(onRead, () => undefined);
    // eslint-disable-next-line
  }, [isNew, id]);

  if (error && !data) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <p className="text-sm whitespace-pre-wrap">
      {data.feedback ||
        (notebook.shared
          ? "O professor ainda não escreveu."
          : "Deixe o professor ler o caderno para receber uma devolutiva.")}
    </p>
  );
}

function ImportDialog(props: { onClose: () => void; onChoose: (text: string) => void }) {
  const { onClose, onChoose } = props;
  const { data, error, loading, reload } = useResource("submissions:mine", listMySubmissions);
  const usable = (data ?? []).filter((s) => s.steps_md || s.equation_latex || s.theory_md);
  return (
    <Dialog title="Trazer uma solução minha" onClose={onClose}>
      {loading && <Loading />}
      {error && <LoadError message={error} onRetry={reload} />}
      {data && usable.length === 0 && (
        <p className="text-sm text-muted">
          Você ainda não publicou soluções com passos ou equação.
        </p>
      )}
      <ul className="text-sm">
        {usable.map((submission) => (
          <li
            key={submission.id}
            className="flex items-center gap-2 border-b border-border py-2 last:border-b-0"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{submission.title}</span>
              <span className="text-xs text-muted">{formatDate(submission.created_at)}</span>
            </span>
            <Button size="sm" onClick={() => onChoose(draftFromSubmission(submission))}>
              Trazer<span className="sr-only"> {submission.title}</span>
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
