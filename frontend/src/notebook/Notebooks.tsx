import { NotebookPen } from "lucide-react";
import { type FormEvent, useState } from "react";

import type { Classroom, User } from "../api/classrooms";
import { createNotebook, fetchNotebook, listNotebooks, type Notebook } from "../api/notebooks";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { NotebookEditor } from "./NotebookEditor";

/** Cadernos de pesquisa: do problema resolvido ao trabalho escrito. */
export function Notebooks({ user, classroom }: { user: User; classroom: Classroom }) {
  const { data, error, loading, reload } = useResource(`notebooks:${classroom.id}`, () =>
    listNotebooks(classroom.id),
  );
  const [open, setOpen] = useState<Notebook | null>(null);
  const action = useAction();
  const isTeacher = classroom.professor.id === user.id;

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    void action.run(async () => setOpen(await createNotebook(classroom.id, title)));
  }

  if (open) {
    return (
      <NotebookEditor
        key={open.id}
        user={user}
        classroom={classroom}
        initial={open}
        onBack={() => {
          setOpen(null);
          reload();
        }}
      />
    );
  }
  if (loading) return <Loading label="Carregando cadernos…" />;
  if (!data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 lg:p-4">
      <header className="border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xl font-semibold">Caderno de pesquisa</h2>
        <p className="mt-1 text-sm text-muted">
          {isTeacher
            ? "Os trabalhos que os acadêmicos compartilharam com você, prontos para uma devolutiva."
            : "Transforme um problema que você resolveu em um trabalho para apresentar ou publicar. Cada parte tem um roteiro, e tudo é salvo enquanto você escreve."}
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
      {data.length === 0 ? (
        <p className="border border-border bg-surface p-4 text-sm text-muted">
          {isTeacher ? "Nenhum trabalho compartilhado ainda." : "Você ainda não começou nenhum."}
        </p>
      ) : (
        <ul className="border border-border bg-surface">
          {data.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-3 border-b border-border p-3 text-sm last:border-b-0"
            >
              <NotebookPen size={18} aria-hidden="true" className="text-accent" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.title}</span>
                <span className="text-xs text-muted">
                  {item.author.id === user.id ? "Seu" : `De ${item.author.name}`}, alterado em{" "}
                  {formatDate(item.updated_at)}
                  {item.author.id === user.id && item.shared && ", compartilhado com o professor"}
                </span>
              </span>
              <Button
                disabled={action.pending}
                onClick={() => void action.run(async () => setOpen(await fetchNotebook(item.id)))}
              >
                Abrir<span className="sr-only"> {item.title}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
