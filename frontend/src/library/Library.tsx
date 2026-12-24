import { FlaskConical, ScanSearch } from "lucide-react";
import { useEffect, useState } from "react";

import { type Attachment, type Classroom, fetchAttachment, type User } from "../api/classrooms";
import { fetchSnapshot, listClassroomGraphs, type SavedGraph } from "../api/graphs";
import { DocumentViewer } from "../documents/DocumentViewer";
import { MathView } from "../math/MathView";
import { formatDate } from "../mural/format";
import type { StudioSource } from "../studio/source";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";

type Origin = "" | "studio" | "crop";
const originOf = (graph: SavedGraph): Origin => (graph.crop_rect ? "crop" : "studio");

function Snapshot({ graph }: { graph: SavedGraph }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    let created: string | undefined;
    fetchSnapshot(graph.id).then(
      (blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      // Sem a miniatura, a linha continua útil pelo título e pela equação.
      () => {},
    );
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [graph.id]);
  return (
    <div className="aspect-[8/5] w-full border border-border bg-surface-muted sm:w-44">
      {url && <img src={url} alt="" className="size-full object-contain" />}
    </div>
  );
}

interface FilterProps {
  label: string;
  all: string;
  value: string;
  options: (readonly [string, string])[];
  onChange: (value: string) => void;
}

const Filter = ({ label, all, value, options, onChange }: FilterProps) => (
  <select
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className="h-8 max-w-60 rounded border border-control bg-surface px-2 text-sm"
  >
    <option value="">{all}</option>
    {options.map(([id, name]) => (
      <option key={id} value={id}>
        {name}
      </option>
    ))}
  </select>
);

interface Props {
  user: User;
  classroom: Classroom;
  onOpenInStudio: (source: StudioSource) => void;
}

export function Library({ user, classroom, onOpenInStudio }: Props) {
  const openInStudio = ({ id }: SavedGraph) => onOpenInStudio({ kind: "grafico", id });
  const { data, error, loading, reload } = useResource(classroom.id, () =>
    listClassroomGraphs(classroom.id),
  );
  const [exercise, setExercise] = useState("");
  const [author, setAuthor] = useState("");
  const [origin, setOrigin] = useState<Origin>("");
  const [viewing, setViewing] = useState<{ graph: SavedGraph; attachment: Attachment } | null>(
    null,
  );
  const opening = useAction();

  if (loading) return <Loading label="Carregando gráficos…" />;
  if (error || !data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;
  if (data.length === 0) {
    return (
      <p className="m-4 max-w-md border border-border bg-surface p-4 text-sm">
        Nenhum gráfico salvo. Salve um no Estúdio ou recorte uma equação de um anexo do mural.
      </p>
    );
  }

  const exercises = new Map(
    data.flatMap((g) => (g.exercise_id ? [[g.exercise_id, g.exercise_title ?? ""] as const] : [])),
  );
  const authors = new Map(data.map((g) => [g.author.id, g.author.name] as const));
  const graphs = data.filter(
    (graph) =>
      (!exercise || graph.exercise_id === exercise) &&
      (!author || graph.author.id === author) &&
      (!origin || originOf(graph) === origin),
  );

  function openDocument(graph: SavedGraph) {
    const id = graph.source_attachment_id;
    if (!id) return;
    void opening.run(async () => setViewing({ graph, attachment: await fetchAttachment(id) }));
  }

  return (
    <div className="m-3 max-w-5xl border border-border bg-surface lg:m-4">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <Filter
          label="Exercício"
          all="Todos os exercícios"
          value={exercise}
          options={[...exercises]}
          onChange={setExercise}
        />
        <Filter
          label="Autor"
          all="Todos os autores"
          value={author}
          options={[...authors]}
          onChange={setAuthor}
        />
        <Filter
          label="Origem"
          all="Todas as origens"
          value={origin}
          options={[
            ["studio", "Estúdio"],
            ["crop", "Recorte de PDF/Foto"],
          ]}
          onChange={(value) => setOrigin(value as Origin)}
        />
        <span className="num text-sm text-muted" role="status">
          {graphs.length} de {data.length}
        </span>
        <FormError message={opening.error} />
      </div>
      {graphs.length === 0 && (
        <p className="p-4 text-sm text-muted">Nenhum gráfico com estes filtros.</p>
      )}
      <ul>
        {graphs.map((graph) => (
          <li
            key={graph.id}
            className="flex flex-col gap-4 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row"
          >
            <Snapshot graph={graph} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-medium">{graph.title}</h2>
              <p className="text-xs text-muted">
                {graph.author.name}, <span className="num">{formatDate(graph.created_at)}</span>
                {graph.private && " (privado)"}
              </p>
              <MathView latex={graph.confirmed_latex} display />
              <p className="text-xs text-muted">
                {graph.crop_rect
                  ? `Recorte da página ${graph.source_page_number ?? 1}`
                  : "Criado no Estúdio"}
                {graph.exercise_title && ` em ${graph.exercise_title}`}
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-stretch">
              <Button onClick={() => openInStudio(graph)}>
                <FlaskConical size={16} aria-hidden="true" />
                Abrir no Estúdio
              </Button>
              {graph.source_attachment_id && (
                <Button disabled={opening.pending} onClick={() => openDocument(graph)}>
                  <ScanSearch size={16} aria-hidden="true" />
                  Ver no documento
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {viewing && (
        <DocumentViewer
          user={user}
          classroom={classroom}
          attachment={viewing.attachment}
          exerciseId={viewing.graph.exercise_id}
          initialGraphId={viewing.graph.id}
          initialPage={viewing.graph.source_page_number ?? 1}
          onOpenInStudio={openInStudio}
          onClose={() => {
            setViewing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
