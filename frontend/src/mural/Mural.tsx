import { MessageSquare, Paperclip } from "lucide-react";
import { useState } from "react";

import {
  type Attachment,
  type Classroom,
  type Exercise,
  type FeedItem,
  type FeedKind,
  type FeedPage,
  fetchFeed,
  type Submission,
  type User,
} from "../api/classrooms";
import { useReadOnly } from "../classroom/readOnly";
import { DocumentViewer } from "../documents/DocumentViewer";
import { Presentation } from "../rounds/Presentation";
import type { StudioSource } from "../studio/source";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { Tabs } from "../ui/Tabs";
import { notify } from "../ui/toast";
import { DeleteExerciseDialog, DeleteSubmissionDialog } from "./deleteDialogs";
import { ExerciseDialog } from "./ExerciseDialog";
import { formatDate, kindIcon, kindLabel } from "./format";
import { ItemDetail } from "./ItemDetail";
import { UploadDialog } from "./UploadDialog";

const FILTERS: readonly { id: FeedKind; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "exercises", label: "Exercícios" },
  { id: "files", label: "Soluções PDF/Foto" },
  { id: "interactive", label: "Interativas" },
];

/** Na tela larga há dois painéis lado a lado, e o da direita nunca deve ficar vazio. */
const hasTwoPanes = () => window.matchMedia?.("(min-width: 1024px)").matches ?? false;

type OpenDialog =
  | { type: "exercise" | "upload"; exercise?: Exercise }
  | { type: "delete"; item: FeedItem }
  | { type: "correct"; submission: Submission }
  | null;

interface Props {
  user: User;
  classroom: Classroom;
  onOpenInStudio: (source: StudioSource) => void;
  /** Leva ao espaço de dúvidas, já citando o exercício. */
  onAsk: (title: string) => void;
}

function KindIcon({ item }: { item: FeedItem }) {
  const Icon = kindIcon(item);
  return <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />;
}

export function Mural({ user, classroom, onOpenInStudio, onAsk }: Props) {
  const [filter, setFilter] = useState<FeedKind>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [extra, setExtra] = useState<{ base: FeedPage; pages: FeedPage[] } | null>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [presenting, setPresenting] = useState<string | null>(null);
  const more = useAction();
  const { data, error, loading, reload } = useResource(`${classroom.id}:${filter}`, () =>
    fetchFeed(classroom.id, filter),
  );
  const isOwner = classroom.professor.id === user.id;
  const readOnly = useReadOnly();

  const pages = data ? [data, ...(extra?.base === data ? extra.pages : [])] : [];
  const items = pages.flatMap((page) => page.items);
  const cursor = pages.at(-1)?.next_cursor ?? null;
  const fallback = selectedId === null && hasTwoPanes() ? items[0] : undefined;
  const selected = items.find((item) => item.id === selectedId) ?? fallback ?? null;

  function loadMore() {
    if (!data) return;
    void more.run(async () => {
      const page = await fetchFeed(classroom.id, filter, cursor);
      setExtra({ base: data, pages: [...pages.slice(1), page] });
    });
  }

  function handleSaved(item: FeedItem) {
    const edited = dialog?.type === "exercise" && dialog.exercise !== undefined;
    if (item.type === "SUBMISSION") {
      notify(item.edited_at ? "Correção salva." : "Arquivo enviado ao mural.");
    } else notify(edited ? "Alterações salvas." : "Exercício publicado para a turma.");
    setDialog(null);
    setFilter("all");
    setSelectedId(item.id);
    reload();
  }

  function handleDeleted(message: string) {
    notify(message);
    setDialog(null);
    setSelectedId(null);
    reload();
  }

  return (
    <div className="mx-auto max-w-7xl gap-4 p-3 lg:grid lg:h-full lg:grid-cols-[minmax(20rem,2fr)_3fr] lg:p-4">
      <section
        aria-label="Publicações"
        className={`max-h-full self-start border border-border bg-surface lg:overflow-y-auto ${selected ? "hidden lg:block" : ""}`}
      >
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            {isOwner && (
              <Button variant="primary" onClick={() => setDialog({ type: "exercise" })}>
                Novo exercício
              </Button>
            )}
            <Button onClick={() => setDialog({ type: "upload" })}>Enviar foto ou PDF</Button>
          </div>
        )}
        <div className="border-b border-border px-1">
          <Tabs label="Filtro do mural" options={FILTERS} value={filter} onChange={setFilter} />
        </div>
        {loading && <Loading label="Carregando mural…" />}
        {error && <LoadError message={error} onRetry={reload} />}
        {data && items.length === 0 && (
          <p className="p-4 text-sm text-muted">
            {filter !== "all"
              ? "Nada neste filtro."
              : readOnly
                ? "O mural está vazio."
                : isOwner
                  ? "O mural está vazio. Publique o primeiro exercício da turma."
                  : "O mural está vazio. Os exercícios do professor aparecem aqui."}
          </p>
        )}
        <ul>
          {items.map((item) => (
            <li key={item.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                aria-current={item.id === selected?.id}
                onClick={() => setSelectedId(item.id)}
                className="flex w-full gap-3 border-l-4 border-transparent px-3 py-3 text-left -outline-offset-2 hover:bg-surface-muted aria-[current=true]:border-accent aria-[current=true]:bg-surface-muted"
              >
                <KindIcon item={item} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.title}</span>
                  <span className="mt-0.5 flex items-center gap-3 text-xs text-muted">
                    <span className="truncate">
                      {kindLabel(item)} de {item.author.name}
                    </span>
                    <span className="num ml-auto shrink-0">{formatDate(item.created_at)}</span>
                    {item.attachments.length > 0 && <Paperclip size={13} aria-label="Com anexo" />}
                    {item.type === "SUBMISSION" && item.comment_count > 0 && (
                      <span className="num inline-flex items-center gap-1">
                        <MessageSquare size={13} aria-label="Comentários" />
                        {item.comment_count}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {cursor && (
          <div className="p-4">
            <Button onClick={loadMore} disabled={more.pending}>
              {more.pending ? "Carregando…" : "Mostrar mais"}
            </Button>
            <FormError message={more.error} />
          </div>
        )}
      </section>

      <section
        aria-label="Publicação selecionada"
        className={`max-h-full self-start lg:overflow-y-auto ${selected ? "border border-border" : "hidden lg:block"}`}
      >
        {selected ? (
          <ItemDetail
            item={selected}
            user={user}
            canEdit={isOwner}
            onBack={() => setSelectedId(null)}
            onOpenInStudio={() =>
              onOpenInStudio({
                kind: selected.type === "EXERCISE" ? "exercicio" : "solucao",
                id: selected.id,
              })
            }
            onPresent={() => setPresenting(selected.id)}
            onOpenAttachment={setAttachment}
            onAsk={() => onAsk(selected.title)}
            onEdit={() =>
              selected.type === "EXERCISE" && setDialog({ type: "exercise", exercise: selected })
            }
            onDelete={() => setDialog({ type: "delete", item: selected })}
            onCorrect={() =>
              selected.type === "SUBMISSION" &&
              setDialog({ type: "correct", submission: selected })
            }
            onUpload={() =>
              selected.type === "EXERCISE" && setDialog({ type: "upload", exercise: selected })
            }
          />
        ) : null}
      </section>

      {attachment && selected && (
        <DocumentViewer
          user={user}
          classroom={classroom}
          attachment={attachment}
          exerciseId={selected.type === "EXERCISE" ? selected.id : selected.exercise_id}
          onOpenInStudio={({ id }) => onOpenInStudio({ kind: "grafico", id })}
          onClose={() => setAttachment(null)}
        />
      )}
      {presenting && (
        <Presentation submissionId={presenting} onClose={() => setPresenting(null)} />
      )}
      {dialog?.type === "exercise" && (
        <ExerciseDialog
          classroomId={classroom.id}
          exercise={dialog.exercise}
          onClose={() => setDialog(null)}
          onSaved={handleSaved}
        />
      )}
      {dialog?.type === "upload" && (
        <UploadDialog
          user={user}
          classroom={classroom}
          exercise={dialog.exercise}
          onClose={() => setDialog(null)}
          onSent={handleSaved}
        />
      )}
      {dialog?.type === "correct" && (
        <UploadDialog
          user={user}
          classroom={classroom}
          correcting={dialog.submission}
          onClose={() => setDialog(null)}
          onSent={handleSaved}
        />
      )}
      {dialog?.type === "delete" && dialog.item.type === "EXERCISE" && (
        <DeleteExerciseDialog
          exercise={dialog.item}
          onClose={() => setDialog(null)}
          onDeleted={handleDeleted}
        />
      )}
      {dialog?.type === "delete" && dialog.item.type === "SUBMISSION" && (
        <DeleteSubmissionDialog
          submission={dialog.item}
          author={dialog.item.author.id === user.id ? null : dialog.item.author.name}
          deadline={dialog.item.sealed_until}
          onClose={() => setDialog(null)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}
