import { type FormEvent, useState } from "react";

import {
  type Classroom,
  type Exercise,
  fetchSubmission,
  publishSubmission,
  type Submission,
  type User,
} from "../api/classrooms";
import { PublishFields } from "../rounds/PublishFields";
import { usePublication } from "../rounds/usePublication";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { FilePicker } from "./FilePicker";
import { prepareFiles } from "./photos";

interface Props {
  user: User;
  classroom: Classroom;
  /** Sem exercício, o diálogo pergunta se o arquivo é de um problema da rodada. */
  exercise?: Exercise | undefined;
  /** Envio que se corrige. Sem arquivo novo, o que já está lá continua. */
  correcting?: Submission | undefined;
  onClose: () => void;
  onSent: (submission: Submission) => void;
}

/** Envio de foto do caderno ou PDF externo. */
export function UploadDialog(props: Props) {
  const { user, classroom, exercise, correcting, onClose, onSent } = props;
  const { pending, error, run } = useAction();
  const [files, setFiles] = useState<File[]>([]);
  const publication = usePublication({
    user,
    classroom,
    exercise: exercise ?? null,
    correcting: correcting ?? null,
  });
  const sealed = correcting?.sealed_until;
  const round = sealed
    ? { is_open: true, deadline: sealed }
    : (publication.exercise?.round ?? null);
  const current = correcting?.attachments.map((a) => a.original_filename).join(", ");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const [first] = files;
    if (!first && !correcting) return;
    const form = new FormData(event.currentTarget);
    const kind = first ? (first.type === "application/pdf" ? "PDF" : "IMAGE") : correcting?.kind;
    void run(async () => {
      onSent(
        await publishSubmission(classroom.id, publication.replaces, {
          kind: kind ?? "IMAGE",
          title: String(form.get("title") ?? ""),
          exercise_id: publication.exercise?.id ?? null,
          theory_md: String(form.get("theory") ?? "").trim(),
          visibility: form.has("private") ? "PRIVATE" : "CLASS_FEED",
          file: await prepareFiles(files),
        }),
      );
    });
  }

  const suggested = exercise ? `${exercise.title}: solução`.slice(0, 160) : "";
  return (
    <Dialog title={correcting ? "Corrigir envio" : "Enviar foto ou PDF"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={correcting?.title ?? suggested}
            className={inputClass}
          />
        </Field>
        <FilePicker
          label={correcting ? "Trocar o arquivo (opcional)" : "Arquivo"}
          hint={
            correcting
              ? `Sem outro, continua ${current}. Um novo toma o lugar de tudo o que está lá.`
              : "Um PDF ou as fotos das páginas, na ordem. Até 15 MB no total."
          }
          required={!correcting}
          files={files}
          onChange={setFiles}
        />
        {publication.fields}
        <PublishFields round={round} previous={correcting ?? null} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending || !publication.ready}>
          {correcting ? "Salvar correção" : "Enviar"}
        </Button>
        {pending && (
          <span role="status" className="ml-3 text-sm text-muted">
            Enviando…
          </span>
        )}
      </form>
    </Dialog>
  );
}

/** Corrige um envio de que só se sabe o identificador, como na lista da rodada. */
export function CorrectUploadDialog(props: Omit<Props, "correcting"> & { submissionId: string }) {
  const { submissionId, ...dialog } = props;
  const { data, error, reload } = useResource(`submission:${submissionId}`, () =>
    fetchSubmission(submissionId),
  );
  if (data) return <UploadDialog {...dialog} correcting={data} />;
  return (
    <Dialog title="Corrigir envio" onClose={props.onClose}>
      {error ? <LoadError message={error} onRetry={reload} /> : <Loading label="Abrindo o envio…" />}
    </Dialog>
  );
}
