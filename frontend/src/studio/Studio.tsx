import { ChartLine, FileDown, ImageDown, PenLine, RotateCcw, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Classroom, Submission, User } from "../api/classrooms";
import { buildReport, downloadBlob, reportFilename } from "../export/report";
import { Controls } from "../lab/Controls";
import { EquationEditor } from "../lab/EquationEditor";
import { GraphPanel } from "../lab/GraphPanel";
import { PRESETS } from "../lab/presets";
import { DEFAULT_SNAPSHOT } from "../lab/snapshot";
import { useLaboratory } from "../lab/useLaboratory";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import { HandwritingDialog } from "../writing/HandwritingDialog";
import { RichText } from "../writing/RichText";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { SaveGraphDialog } from "./SaveGraphDialog";
import { BLANK_SEED, type StudioSeed } from "./seed";
import { renderReport, SendDialog } from "./SendDialog";
import { StepsEditor } from "./StepsEditor";
import { useAttempt } from "./useAttempt";

type Format = "pdf" | "png";
const PRESET_GROUPS = [
  { label: "Primeira ordem", order: 1 },
  { label: "Segunda ordem", order: 2 },
] as const;

interface Props {
  user?: User;
  classroom?: Classroom | undefined;
  /** Conteúdo inicial. Troque a `key` ao mudar. */
  seed?: StudioSeed;
  onSent?: (submission: Submission) => void;
  onGraphSaved?: () => void;
  /** Abre o estudo de calor ou de corda. */
  onOpenField?: (model: "heat" | "wave") => void;
}

/** Só há rascunho para trabalho próprio: resolver um exercício ou começar do zero. */
function draftKey(user: User | undefined, classroom: Classroom | undefined, seed: StudioSeed) {
  const isOwnWork = seed === BLANK_SEED || seed.statement !== null;
  if (!user || !classroom || !isOwnWork) return null;
  return `verhulst.draft.${user.id}.${classroom.id}.${seed.exerciseId ?? "livre"}`;
}

export function Studio({ user, classroom, seed = BLANK_SEED, onSent, onGraphSaved, onOpenField }: Props) {
  const key = draftKey(user, classroom, seed);
  const [draft, setDraft] = useState(() => loadDraft(key));
  const lab = useLaboratory(draft?.snapshot ?? seed.snapshot);
  const [title, setTitle] = useState(draft?.title ?? seed.title);
  const [dialog, setDialog] = useState<"send" | "save" | "write" | null>(null);
  const [statement, setStatement] = useState(seed.statement ?? draft?.statement ?? "");
  /** O editor só é baixado se a pessoa abrir esta parte. */
  const [statementOpened, setStatementOpened] = useState(false);
  const [statementVersion, setStatementVersion] = useState(0);
  const [steps, setSteps] = useState(draft?.steps ?? seed.steps);
  const attempt = useAttempt(lab);
  const [exporting, setExporting] = useState<Format | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const report = buildReport(lab, { title, statement, steps });
  const preset = PRESETS.find((p) => p.latex === lab.snapshot.latex);

  const { snapshot, update } = lab;
  const untouched = useRef(true);
  useEffect(() => {
    // O primeiro efeito é a montagem, não uma edição.
    if (untouched.current) {
      untouched.current = false;
      return;
    }
    if (key === null) return;
    const timer = setTimeout(() => saveDraft(key, { title, statement, steps, snapshot }), 500);
    return () => clearTimeout(timer);
    // `snapshot` é recriado a cada render; os campos abaixo são os que a pessoa edita.
    // eslint-disable-next-line
  }, [key, title, statement, steps, JSON.stringify(snapshot)]);

  function discardDraft() {
    attempt.clear();
    setDraft(null);
    setTitle(seed.title);
    setStatement(seed.statement ?? "");
    setStatementVersion((n) => n + 1);
    setSteps(seed.steps);
    update({ ...DEFAULT_SNAPSHOT, ...seed.snapshot });
  }

  /** Volta os números ao modelo ou ao exercício, sem tocar na equação nem no texto. */
  function resetParameters() {
    const { values, y0, v0, dt, tMax } = {
      ...DEFAULT_SNAPSHOT,
      ...(seed.exerciseId || !preset ? seed.snapshot : preset.overrides),
    };
    update({ values, y0, v0, dt, tMax });
  }

  function applyPreset(id: string) {
    if (id === "heat" || id === "wave") {
      onOpenField?.(id);
      return;
    }
    const next = PRESETS.find((p) => p.id === id);
    if (!next) return;
    const { y0, v0, dt, tMax } = DEFAULT_SNAPSHOT;
    lab.update({ latex: next.latex, values: {}, y0, v0, dt, tMax, ...next.overrides });
  }

  async function exportAs(format: Format) {
    if (!report) return;
    setExporting(format);
    setExportError(null);
    try {
      const blob = await renderReport(report, format);
      downloadBlob(blob, reportFilename(report.title, format));
    } catch (error) {
      console.error(error);
      setExportError(`Não foi possível gerar o ${format.toUpperCase()}. Tente de novo.`);
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-3 lg:h-full lg:px-4">
      <div className="flex flex-wrap items-center gap-2 border border-border bg-surface px-3 py-2">
        <input
          aria-label="Título da resolução"
          placeholder="Título da resolução"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-9 min-w-full flex-1 sm:min-w-48 rounded border border-border px-2 text-sm font-medium placeholder:font-normal placeholder:text-muted"
        />
        {exportError && (
          <span role="alert" className="text-sm text-danger">
            {exportError}
          </span>
        )}
        {!report && (
          <span className="text-sm text-muted">Corrija a equação para baixar ou publicar.</span>
        )}
        <Button disabled={!report || exporting !== null} onClick={() => void exportAs("png")}>
          <ImageDown size={16} aria-hidden="true" />
          {exporting === "png" ? "Gerando PNG…" : "Baixar PNG"}
        </Button>
        <Button disabled={!report || exporting !== null} onClick={() => void exportAs("pdf")}>
          <FileDown size={16} aria-hidden="true" />
          {exporting === "pdf" ? "Gerando PDF…" : "Baixar PDF"}
        </Button>
        {classroom && (
          <>
            <Button disabled={!report} onClick={() => setDialog("save")}>
              <ChartLine size={16} aria-hidden="true" />
              Salvar gráfico
            </Button>
            <Button variant="primary" disabled={!report} onClick={() => setDialog("send")}>
              <Send size={16} aria-hidden="true" />
              Publicar no mural
            </Button>
          </>
        )}
      </div>

      {draft && (
        <p
          role="status"
          className="flex flex-wrap items-center gap-3 border border-border bg-surface px-3 py-2 text-sm"
        >
          Recuperamos o que você estava fazendo.
          <Button size="sm" onClick={discardDraft}>
            Começar de novo
          </Button>
        </p>
      )}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
        <section
          aria-label="Resolução"
          className="min-w-0 divide-y divide-border border border-border bg-surface lg:overflow-y-auto"
        >
          <details
            className="px-4 py-3"
            open={seed.statement !== null}
            onToggle={(event) => event.currentTarget.open && setStatementOpened(true)}
          >
            <summary className="cursor-pointer text-sm font-medium">Enunciado</summary>
            {seed.statement !== null ? (
              <Markdown source={statement || "*Sem enunciado; veja o anexo no mural.*"} />
            ) : (
              statementOpened && (
              <div className="mt-2">
                <RichText
                  key={statementVersion}
                  label="Enunciado"
                  initial={statement}
                  onChange={setStatement}
                />
              </div>
              )
            )}
          </details>

          <div className="px-4 py-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium">Equação</h2>
              <select
                aria-label="Modelo"
                value={preset?.id ?? ""}
                onChange={(event) => applyPreset(event.target.value)}
                className="h-8 rounded border border-control bg-surface px-2 text-sm"
              >
                <option value="" disabled>
                  Equação própria
                </option>
                {PRESET_GROUPS.map(({ label, order }) => (
                  <optgroup key={label} label={label}>
                    {PRESETS.filter((p) => p.latex.includes("^{2}") === (order === 2)).map(
                      ({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ),
                    )}
                  </optgroup>
                ))}
                {onOpenField && (
                  <optgroup label="Equações parciais">
                    <option value="heat">Calor em uma barra</option>
                    <option value="wave">Corda vibrante</option>
                  </optgroup>
                )}
              </select>
            </div>
            <EquationEditor lab={lab} />
            <Button size="sm" className="mb-2" onClick={() => setDialog("write")}>
              <PenLine size={14} aria-hidden="true" />
              Escrever equação à mão
            </Button>
            {preset && <p className="text-sm text-muted">{preset.note}</p>}
          </div>

          <div className="px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-medium">Parâmetros</h2>
              <Button size="sm" onClick={resetParameters}>
                <RotateCcw size={14} aria-hidden="true" />
                Restaurar valores
              </Button>
            </div>
            <Controls lab={lab} />
          </div>

          <div className="px-4 pt-3 pb-4">
            <h2 className="mb-2 text-sm font-medium">Passos da resolução</h2>
            <StepsEditor
              value={steps}
              onChange={setSteps}
              attempt={{
                ...attempt,
                check: (id, latex) => {
                  // A curva da solução só aparece nesta vista.
                  update({ view: "evolution" });
                  attempt.check(id, latex);
                },
              }}
              solutionName={`${lab.equation?.dependent_var ?? "P"}(${lab.equation?.independent_var ?? "t"})`}
            />
          </div>
        </section>
        <section
          aria-label="Laboratório gráfico"
          className="min-w-0 border border-border lg:overflow-y-auto"
        >
          <GraphPanel lab={lab} attempt={attempt.verdict?.curve ?? null} />
        </section>
      </div>
      {dialog === "write" && (
        <HandwritingDialog
          purpose="equation"
          onClose={() => setDialog(null)}
          onUse={(latex) => {
            setDialog(null);
            update({ latex });
          }}
        />
      )}
      {dialog === "send" && classroom && report && (
        <SendDialog
          classroomId={classroom.id}
          exerciseId={seed.exerciseId}
          round={seed.round ?? null}
          report={report}
          snapshot={lab.snapshot}
          onClose={() => setDialog(null)}
          onSent={(submission) => {
            if (key) clearDraft(key);
            setDialog(null);
            onSent?.(submission);
          }}
        />
      )}
      {dialog === "save" && classroom && report && (
        <SaveGraphDialog
          classroomId={classroom.id}
          exerciseId={seed.exerciseId}
          report={report}
          snapshot={lab.snapshot}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onGraphSaved?.();
          }}
        />
      )}
    </div>
  );
}
