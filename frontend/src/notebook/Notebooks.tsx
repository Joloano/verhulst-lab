import { NotebookPen } from "lucide-react";
import { type FormEvent, useState } from "react";

import type { Classroom, User } from "../api/classrooms";
import {
  createNotebook,
  fetchNotebook,
  listSharedNotebooks,
  type Notebook,
  type NotebookRef,
} from "../api/notebooks";
import { useReadOnly } from "../classroom/readOnly";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { type Resource, useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { NotebookEditor } from "./NotebookEditor";
import { copyKeys } from "./work";

interface Props {
  user: User;
  /** Turma à vista, ou nenhuma: os cadernos são de quem os escreve. */
  classroom: Classroom | null;
  /** Os cadernos da própria pessoa, que a barra também acompanha. */
  mine: Resource<NotebookRef[]>;
}

/** Cadernos de pesquisa: do problema resolvido ao trabalho escrito. */
export function Notebooks({ user, classroom, mine }: Props) {
  const reviewed = classroom?.professor.id === user.id ? classroom : null;
  // Em uma turma arquivada, o caderno novo nasce sem turma.
  const home = useReadOnly() ? null : classroom;
  const shared = useResource(reviewed && `notebooks:${reviewed.id}`, () =>
    listSharedNotebooks(reviewed?.id ?? ""),
  );
  const [open, setOpen] = useState<Notebook | null>(null);
  const action = useAction();

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    void action.run(async () => setOpen(await createNotebook(title, home?.id ?? null)));
  }

  if (open) {
    return (
      <NotebookEditor
        key={open.id}
        user={user}
        initial={open}
        hasNewFeedback={mine.data?.find(({ id }) => id === open.id)?.feedback_unread ?? false}
        onFeedbackRead={mine.reload}
        onOpen={setOpen}
        onBack={() => {
          setOpen(null);
          mine.reload();
          shared.reload();
        }}
      />
    );
  }

  const list = (title: string, empty: string, { data, error, reload }: typeof mine) => (
    <section aria-label={title} className="border border-border bg-surface">
      <h3 className="border-b border-border px-3 py-2 text-sm font-medium">{title}</h3>
      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <Loading label="Carregando cadernos…" />}
      {data?.length === 0 && <p className="p-3 text-sm text-muted">{empty}</p>}
      <ul>
        {data?.map((item) => (
          <NotebookRow
            key={item.id}
            item={item}
            isMine={item.author.id === user.id}
            isWaiting={copyKeys(user.id, item.id).length > 0}
            disabled={action.pending}
            onOpen={() => void action.run(async () => setOpen(await fetchNotebook(item.id)))}
          />
        ))}
      </ul>
    </section>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 lg:p-4">
      <header className="border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xl font-semibold">Caderno de pesquisa</h2>
        <p className="mt-1 text-sm text-muted">
          Transforme um problema que você resolveu em um trabalho para apresentar ou publicar. Cada
          parte tem um roteiro, e tudo é salvo enquanto você escreve. O caderno é seu: continua com
          você ao sair da turma.
        </p>
        <form onSubmit={create} className="mt-3 flex flex-wrap gap-2">
          <input
            name="title"
            required
            maxLength={300}
            aria-label="Título do novo trabalho"
            placeholder="Título provisório do trabalho"
            className={`${inputClass} min-w-56 flex-1`}
          />
          <Button type="submit" variant="primary" disabled={action.pending}>
            Começar um trabalho
          </Button>
        </form>
        <FormError message={action.error} />
      </header>
      {reviewed &&
        list(`Compartilhados com você em ${reviewed.title}`, "Nenhum trabalho ainda.", shared)}
      {list("Seus trabalhos", "Você ainda não começou nenhum.", mine)}
    </div>
  );
}

function NotebookRow(props: {
  item: NotebookRef;
  isMine: boolean;
  /** Este navegador guarda mudanças que não chegaram ao servidor. */
  isWaiting: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const { item, isMine, isWaiting, disabled, onOpen } = props;
  const sign = isMine
    ? item.feedback_unread && "Nova devolutiva"
    : item.feedback_at === null
      ? "Sem devolutiva"
      : item.changed_since_feedback && "Mudou depois da sua devolutiva";
  const details = isMine
    ? [
        item.classroom?.title ?? "Sem turma",
        `alterado em ${formatDate(item.updated_at)}`,
        item.classroom && item.shared && "compartilhado com o professor",
      ]
    : [`De ${item.author.name}`, `alterado em ${formatDate(item.updated_at)}`];
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border p-3 text-sm last:border-b-0">
      <NotebookPen size={18} aria-hidden="true" className="text-accent" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{item.title}</span>
        <span className="text-xs text-muted">{details.filter(Boolean).join(", ")}</span>
        {sign && <span className="block text-sm font-medium text-accent">{sign}</span>}
        {isWaiting && (
          <span className="block text-xs text-danger">
            Há mudanças não salvas, guardadas neste navegador
          </span>
        )}
      </span>
      <Button disabled={disabled} onClick={onOpen}>
        Abrir <span className="sr-only">{item.title}</span>
      </Button>
    </li>
  );
}
