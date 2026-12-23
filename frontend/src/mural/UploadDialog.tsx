import type { FormEvent } from "react";

import { createSubmission, type Exercise, type Submission } from "../api/classrooms";
import { PublishFields } from "../rounds/PublishFields";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { ACCEPTED_FILES } from "./format";

interface Props {
  classroomId: string;
  exercise?: Exercise | undefined;
  onClose: () => void;
  onSent: (submission: Submission) => void;
}

/** Envio de foto do caderno ou PDF externo. */
export function UploadDialog({ classroomId, exercise, onClose, onSent }: Props) {
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File)) return;
    void run(async () => {
      onSent(
        await createSubmission(classroomId, {
          kind: file.type === "application/pdf" ? "PDF" : "IMAGE",
          title: String(form.get("title") ?? ""),
          exercise_id: exercise?.id ?? null,
          theory_md: String(form.get("theory") ?? "").trim(),
          visibility: form.has("private") ? "PRIVATE" : "CLASS_FEED",
          file,
        }),
      );
    });
  }

  return (
    <Dialog title="Enviar foto ou PDF" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={exercise ? `${exercise.title}: solução`.slice(0, 160) : ""}
            className={inputClass}
          />
        </Field>
        <Field label="Arquivo" hint="PDF, PNG, JPEG ou WebP, até 15 MB.">
          <input name="file" type="file" required accept={ACCEPTED_FILES} className="text-sm" />
        </Field>
        <PublishFields round={exercise?.round ?? null} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Enviando…" : "Enviar"}
        </Button>
      </form>
    </Dialog>
  );
}
