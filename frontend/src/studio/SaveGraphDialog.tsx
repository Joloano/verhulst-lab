import type { FormEvent } from "react";

import { type SavedGraph, saveGraph } from "../api/graphs";
import { dataUrlToBlob, type Report } from "../export/report";
import { figureToPng } from "../lab/Plot";
import { graphConfigOf, type LabSnapshot } from "../lab/snapshot";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

interface Props {
  classroomId: string;
  exerciseId: string | null;
  report: Report;
  snapshot: LabSnapshot;
  onClose: () => void;
  onSaved: (graph: SavedGraph) => void;
}

export function SaveGraphDialog(props: Props) {
  const { classroomId, exerciseId, report, snapshot, onClose, onSaved } = props;
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    void run(async () => {
      const png = await figureToPng(report.figure, { width: 640, height: 400, scale: 2 });
      const { params, viewConfig } = graphConfigOf(snapshot);
      onSaved(
        await saveGraph(classroomId, {
          title,
          confirmed_latex: snapshot.latex,
          params,
          viewConfig,
          exerciseId,
          snapshot: dataUrlToBlob(png),
        }),
      );
    });
  }

  return (
    <Dialog title="Salvar na biblioteca da turma" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome do gráfico" hint="Toda a turma poderá abrir este gráfico.">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={report.title}
            className={inputClass}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Salvando…" : "Salvar gráfico"}
        </Button>
      </form>
    </Dialog>
  );
}
