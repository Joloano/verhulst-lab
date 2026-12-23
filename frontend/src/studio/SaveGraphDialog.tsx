import type { FormEvent } from "react";

import type { Classroom, Exercise, User } from "../api/classrooms";
import { type SavedGraph, saveGraph } from "../api/graphs";
import { dataUrlToBlob, type Report } from "../export/report";
import { figureToPng } from "../lab/Plot";
import { graphConfigOf, type LabSnapshot } from "../lab/snapshot";
import { useProblemChoice } from "../rounds/problemChoice";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

interface Props {
  user: User;
  classroom: Classroom;
  exercise: Exercise | null;
  report: Report;
  snapshot: LabSnapshot;
  onClose: () => void;
  onSaved: (graph: SavedGraph) => void;
}

export function SaveGraphDialog(props: Props) {
  const { user, classroom, exercise, report, snapshot, onClose, onSaved } = props;
  const { pending, error, run } = useAction();
  const problem = useProblemChoice({
    user,
    classroom,
    exercise,
    question: "O gráfico é de qual problema?",
  });
  const isSealed = problem.exercise?.round?.is_open ?? false;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    void run(async () => {
      const png = await figureToPng(report.figure, { width: 640, height: 400, scale: 2 });
      const { params, viewConfig } = graphConfigOf(snapshot);
      onSaved(
        await saveGraph(classroom.id, {
          title,
          confirmed_latex: snapshot.latex,
          params,
          viewConfig,
          exerciseId: problem.exercise?.id ?? null,
          snapshot: dataUrlToBlob(png),
        }),
      );
    });
  }

  return (
    <Dialog title="Salvar na biblioteca da turma" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Nome do gráfico"
          hint={
            isSealed
              ? "Os colegas só poderão abrir este gráfico depois do prazo da rodada."
              : "Toda a turma poderá abrir este gráfico."
          }
        >
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={report.title}
            className={inputClass}
          />
        </Field>
        {problem.field}
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending || !problem.ready}>
          {pending ? "Salvando…" : "Salvar gráfico"}
        </Button>
      </form>
    </Dialog>
  );
}
