import type { FormEvent } from "react";

import {
  type Classroom,
  createSubmission,
  type Exercise,
  type Submission,
  type SubmissionKind,
  type User,
} from "../api/classrooms";
import { type Report, reportFilename } from "../export/report";
import { type LabSnapshot, paramsOf } from "../lab/snapshot";
import { useProblemChoice } from "../rounds/problemChoice";
import { PublishFields } from "../rounds/PublishFields";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

const FORMATS: readonly { id: SubmissionKind; label: string; hint: string }[] = [
  { id: "INTERACTIVE", label: "Interativa", hint: "A turma abre no Estúdio e move os sliders." },
  { id: "PDF", label: "PDF", hint: "Enunciado, passos, parâmetros e gráfico." },
  { id: "IMAGE", label: "Foto (PNG)", hint: "Cartão com equação, parâmetros e gráfico." },
];

export async function renderReport(report: Report, format: "pdf" | "png"): Promise<Blob> {
  return format === "pdf"
    ? (await import("../export/pdf")).reportToPdf(report)
    : (await import("../export/png")).reportToPng(report);
}

interface Props {
  user: User;
  classroom: Classroom;
  exercise: Exercise | null;
  report: Report;
  snapshot: LabSnapshot;
  onClose: () => void;
  onSent: (submission: Submission) => void;
}

export function SendDialog(props: Props) {
  const { user, classroom, exercise, report, snapshot, onClose, onSent } = props;
  const { pending, error, run } = useAction();
  const problem = useProblemChoice({
    user,
    classroom,
    exercise,
    question: "É a solução de qual problema?",
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const kind = String(form.get("kind")) as SubmissionKind;
    const title = String(form.get("title") ?? "").trim();
    const theory = String(form.get("theory") ?? "").trim();
    void run(async () => {
      let file: File | null = null;
      if (kind !== "INTERACTIVE") {
        const format = kind === "PDF" ? "pdf" : "png";
        const blob = await renderReport({ ...report, title, theory }, format);
        file = new File([blob], reportFilename(title, format), { type: blob.type });
      }
      onSent(
        await createSubmission(classroom.id, {
          kind,
          title,
          exercise_id: problem.exercise?.id ?? null,
          visibility: form.has("private") ? "PRIVATE" : "CLASS_FEED",
          steps_md: report.steps,
          theory_md: theory,
          equation_latex: snapshot.latex,
          params_json: JSON.stringify(paramsOf(snapshot)),
          file,
        }),
      );
    });
  }

  return (
    <Dialog title="Publicar no mural" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={report.title}
            className={inputClass}
          />
        </Field>
        <fieldset className="text-sm">
          <legend className="mb-1 font-medium">Formato</legend>
          {FORMATS.map(({ id, label, hint }) => (
            <label key={id} className="flex items-baseline gap-2 border-t border-border py-2">
              <input
                type="radio"
                name="kind"
                value={id}
                defaultChecked={id === "INTERACTIVE"}
                aria-label={label}
                className="accent-accent"
              />
              <span className="w-24 shrink-0">{label}</span>
              <span className="text-muted">{hint}</span>
            </label>
          ))}
        </fieldset>
        {problem.field}
        <PublishFields round={problem.exercise?.round ?? null} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending || !problem.ready}>
          {pending ? "Publicando…" : "Publicar"}
        </Button>
      </form>
    </Dialog>
  );
}
