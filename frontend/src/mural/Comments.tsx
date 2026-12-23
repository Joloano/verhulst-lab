import { type FormEvent, useState } from "react";

import { addComment, type Comment, listComments } from "../api/classrooms";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { formatDate } from "./format";

export function Comments({ submissionId }: { submissionId: string }) {
  const { data, error, loading, reload } = useResource(submissionId, () =>
    listComments(submissionId),
  );
  const [added, setAdded] = useState<Comment[]>([]);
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
  const comments = [...(data ?? []), ...added.filter((c) => !known.has(c.id))];
  return (
    <section aria-label="Comentários" className="border-t border-border px-4 py-3">
      <h3 className="mb-2 text-sm font-medium">Comentários</h3>
      {comments.length === 0 && <p className="text-sm text-muted">Nenhum comentário ainda.</p>}
      <ul className="space-y-3">
        {comments.map((comment) => (
          <li key={comment.id} className="text-sm">
            <span className="font-medium">{comment.author.name}</span>{" "}
            <span className="num text-xs text-muted">{formatDate(comment.created_at)}</span>
            <p className="whitespace-pre-wrap">{comment.body}</p>
          </li>
        ))}
      </ul>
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
    </section>
  );
}
