import { type FormEvent, useState } from "react";

import {
  addComment,
  type Comment,
  deleteComment,
  listComments,
  type User,
} from "../api/classrooms";
import { useReadOnly } from "../classroom/readOnly";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import { formatDate } from "./format";

interface Props {
  submissionId: string;
  user: User;
  /** O professor da turma exclui o comentário de qualquer pessoa. */
  moderates: boolean;
}

export function Comments({ submissionId, user, moderates }: Props) {
  const { data, error, loading, reload } = useResource(submissionId, () =>
    listComments(submissionId),
  );
  const readOnly = useReadOnly();
  const [added, setAdded] = useState<Comment[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<Comment | null>(null);
  const [body, setBody] = useState("");
  const action = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      const comment = await addComment(submissionId, body);
      setAdded((current) => [...current, comment]);
      setBody("");
    });
  }

  if (loading) return <Loading label="Carregando comentários…" />;
  if (error) return <LoadError message={error} onRetry={reload} />;
  const known = new Set(data?.map((c) => c.id));
  const comments = [...(data ?? []), ...added.filter((c) => !known.has(c.id))].filter(
    (c) => !removed.includes(c.id),
  );
  return (
    <section aria-label="Comentários" className="border-t border-border px-4 py-3">
      <h3 className="mb-2 text-sm font-medium">Comentários</h3>
      {comments.length === 0 && <p className="text-sm text-muted">Nenhum comentário.</p>}
      <ul className="space-y-3">
        {comments.map((comment) => (
          <li key={comment.id} className="flex items-start gap-3 text-sm">
            <div className="min-w-0 flex-1">
              <span className="font-medium">{comment.author.name}</span>{" "}
              <span className="num text-xs text-muted">{formatDate(comment.created_at)}</span>
              <p className="break-words whitespace-pre-wrap">{comment.body}</p>
            </div>
            {(moderates || comment.author.id === user.id) && (
              <Button size="sm" onClick={() => setDeleting(comment)}>
                Excluir{" "}
                <span className="sr-only">comentário de {comment.author.name}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <textarea
            aria-label="Novo comentário"
            rows={2}
            required
            maxLength={4000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className={inputClass}
          />
          <FormError message={action.error} />
          <Button type="submit" disabled={action.pending || !body.trim()}>
            Comentar
          </Button>
        </form>
      )}
      {deleting && (
        <ConfirmDialog
          title="Excluir comentário"
          action="Excluir comentário"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await deleteComment(deleting.id);
            setRemoved((current) => [...current, deleting.id]);
            setDeleting(null);
            notify("Comentário excluído.");
          }}
        >
          <p>
            {deleting.author.id === user.id
              ? "O seu comentário"
              : `O comentário de ${deleting.author.name}`}{" "}
            some para todos. Não dá para desfazer.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
