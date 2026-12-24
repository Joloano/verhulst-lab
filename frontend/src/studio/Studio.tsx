import { FilePlus, PenLine, RotateCcw } from "lucide-react";
import { useState } from "react";

import type { Classroom, Exercise, Submission, User } from "../api/classrooms";
import type { ParsedEquation } from "../api/math";
import { useReadOnly } from "../classroom/readOnly";
import { buildReport } from "../export/report";
import { checkableHint } from "../lab/attempt";
import { Controls } from "../lab/Controls";
import { EquationEditor } from "../lab/EquationEditor";
import { GraphPanel } from "../lab/GraphPanel";
import { PRESET_GROUPS, presetGroup, PRESETS } from "../lab/presets";
import {
  graphConfigOf,
  type LabSnapshot,
  paramsOf,
  restoreSnapshot,
  startingSnapshot,
} from "../lab/snapshot";
import { isSystem, placeReading } from "../lab/system";
import { useLaboratory } from "../lab/useLaboratory";
import { Button } from "../ui/Button";
import { HandwritingDialog } from "../writing/HandwritingDialog";
import { RichText } from "../writing/RichText";
import { DraftGate, DraftLabel, DraftNotice, type OpenDraft, useDraft } from "./DraftGate";
import { ExerciseStatement, RecoveredNotice } from "./notices";
import { composeStudy } from "./publish";
import { ReportActions } from "./ReportActions";
import { SaveGraphDialog } from "./SaveGraphDialog";
import { BLANK_SEED, type StudioSeed } from "./seed";
import { SendDialog } from "./SendDialog";
import { StepsEditor } from "./StepsEditor";
import { useAttempt } from "./useAttempt";

interface Props {
  user?: User;
  classroom?: Classroom | undefined;
  /** Conteúdo inicial. Troque a `key` ao mudar. */
  seed?: StudioSeed;
  onSent?: (submission: Submission) => void;
  onGraphSaved?: () => void;
  /** Abre o estudo de calor ou de corda. */
  onOpenField?: (model: "heat" | "wave") => void;
  /** Deixa este trabalho guardado e abre o Estúdio em branco. */
  onLeave?: () => void;
}

/** Quem procura a equação ainda não recebe pronto o que a solução dela responde. */
function isAnswerHidden(exercise: Exercise | null): boolean {
  // Com a equação em mãos, é o professor ou ela foi entregue.
  if (!exercise?.model_hidden || exercise.canonical_latex !== null) return false;
  return exercise.round?.is_open ?? true;
}

function withheldReason(exercise: Exercise | null, equation: ParsedEquation | null): string {
  const reveal = exercise?.round ? ", ou quando o prazo terminar" : "";
  if (!equation?.second) {
    return `A solução exata, os equilíbrios e os erros aparecem quando a sua solução conferir${reveal}.`;
  }
  const names = `${equation.dependent_var} e ${equation.second.dependent_var}`;
  return `Os equilíbrios e os erros aparecem quando conferir uma relação entre ${names} que valha em toda a órbita${reveal}.`;
}

interface Work {
  title: string;
  /** Vazio quando se resolve um exercício, que tem o próprio enunciado. */
  statement: string;
  steps: string;
  snapshot: LabSnapshot;
  /** A solução escrita já conferiu, então o diagnóstico pode aparecer. */
  solved: boolean;
}

function restoreWork(value: unknown): Work | null {
  if (typeof value !== "object" || value === null) return null;
  const { title, statement, steps, snapshot } = value as Record<string, unknown>;
  if (typeof title !== "string" || typeof statement !== "string") return null;
  if (typeof steps !== "string" || typeof snapshot !== "object" || !snapshot) return null;
  const latex = "latex" in snapshot && typeof snapshot.latex === "string" ? snapshot.latex : "";
  const solved = "solved" in value && value.solved === true;
  return { title, statement, steps, snapshot: restoreSnapshot(latex, snapshot), solved };
}

/** O trabalho antes de qualquer mudança. */
const startOf = ({ title, steps, snapshot }: StudioSeed): Work => ({
  title,
  statement: "",
  steps,
  snapshot: { ...startingSnapshot(snapshot.latex ?? ""), ...snapshot },
  solved: false,
});

export function Studio(props: Props) {
  const { user, classroom, seed = BLANK_SEED } = props;
  return (
    <DraftGate
      place={
        user && classroom ? { userId: user.id, classroomId: classroom.id, slot: seed.draft } : null
      }
      start={startOf(seed)}
      restore={restoreWork}
    >
      {(draft) => <Desk {...props} seed={seed} draft={draft} />}
    </DraftGate>
  );
}

function Desk(props: Props & { seed: StudioSeed; draft: OpenDraft<Work> }) {
  const { user, classroom, seed, onSent, onGraphSaved, onOpenField, onLeave } = props;
  const { opened, start } = props.draft;
  const { exercise } = seed;
  const readOnly = useReadOnly();
  const correcting = seed.submission?.author.id === user?.id ? (seed.submission ?? null) : null;
  const [found, setFound] = useState(opened.work !== start);
  const [solved, setSolved] = useState(opened.work.solved);
  const isWithheld = !solved && isAnswerHidden(exercise);
  /** Chegar à equação faz parte do problema, então não se oferecem modelos prontos. */
  const seeksModel = exercise?.model_hidden === true && exercise.canonical_latex === null;
  const lab = useLaboratory(opened.work.snapshot, { hidesAnswers: isWithheld });
  const withheld = isWithheld ? withheldReason(exercise, lab.equation) : null;
  const [title, setTitle] = useState(opened.work.title);
  const [dialog, setDialog] = useState<"send" | "save" | "write" | null>(null);
  const [ownStatement, setStatement] = useState(opened.work.statement);
  const statement = exercise?.statement_md ?? ownStatement;
  /** O editor só é baixado se a pessoa abrir esta parte. */
  const [statementOpened, setStatementOpened] = useState(false);
  const [statementVersion, setStatementVersion] = useState(0);
  const [steps, setSteps] = useState(opened.work.steps);
  const attempt = useAttempt(lab);
  // Só uma solução tem curva ou órbita; uma equação equivalente também confere, mas não basta.
  const isSolution = [...attempt.verdicts.values()].some(
    ({ status, curve, isOrbit }) => status === "correct" && (curve || isOrbit),
  );
  if (!solved && isSolution) setSolved(true);

  const report = buildReport(
    lab,
    { title, statement, steps },
    { hidesDiagnostics: isWithheld },
  );
  const preset = PRESETS.find((p) => p.latex === lab.snapshot.latex);

  const { update } = lab;
  const work: Work = {
    title,
    statement: exercise ? "" : ownStatement,
    steps,
    snapshot: lab.chosen,
    solved,
  };
  const draft = useDraft(props.draft, work);

  function discardDraft() {
    attempt.clear();
    setFound(false);
    setTitle(start.title);
    setStatement(start.statement);
    setStatementVersion((n) => n + 1);
    setSteps(start.steps);
    setSolved(start.solved);
    update(start.snapshot);
  }

  /** Volta os números ao modelo ou ao exercício, sem tocar na equação nem no texto. */
  function resetParameters() {
    const { latex } = lab.snapshot;
    const given = exercise || !preset ? seed.snapshot : { latex, ...preset.overrides };
    // Os números de uma equação não servem ao sistema que a pessoa escreveu no lugar dela.
    const fits = isSystem(given.latex ?? "") === isSystem(latex);
    const { values, y0, v0, dt, tMax } = { ...startingSnapshot(latex), ...(fits ? given : {}) };
    update({ values, y0, v0, dt, tMax });
  }

  function applyPreset(id: string) {
    if (id === "heat" || id === "wave") {
      onOpenField?.(id);
      return;
    }
    const next = PRESETS.find((p) => p.id === id);
    if (!next) return;
    const { latex, values, y0, v0, dt, tMax } = startingSnapshot(next.latex);
    lab.update({ latex, values, y0, v0, dt, tMax, ...next.overrides });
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
        <DraftLabel draft={draft} />
        {!report && (
          <span className="text-sm text-muted">
            {lab.status === "empty" ? "Escreva" : "Corrija"} a equação para publicar.
          </span>
        )}
        {onLeave && (
          <Button onClick={onLeave} title="Guarda este trabalho e abre o Estúdio em branco">
            <FilePlus size={16} aria-hidden="true" />
            Estudo livre
          </Button>
        )}
        <ReportActions
          report={report}
          canShare={Boolean(user && classroom) && !readOnly}
          sendLabel={correcting && !correcting.locked ? "Salvar correção" : "Publicar no mural"}
          onSave={() => setDialog("save")}
          onSend={() => setDialog("send")}
        />
      </div>

      <DraftNotice draft={draft} />
      {found && <RecoveredNotice onDiscard={discardDraft} />}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
        <section
          aria-label="Resolução"
          className="min-w-0 divide-y divide-border border border-border bg-surface lg:overflow-y-auto"
        >
          {exercise ? (
            <ExerciseStatement exercise={exercise} />
          ) : (
            <details
              className="px-4 py-3"
              onToggle={(event) => event.currentTarget.open && setStatementOpened(true)}
            >
              <summary className="cursor-pointer text-sm font-medium">Enunciado</summary>
              {statementOpened && (
                <div className="mt-2">
                  <RichText
                    key={statementVersion}
                    label="Enunciado"
                    initial={statement}
                    onChange={setStatement}
                  />
                </div>
              )}
            </details>
          )}

          <div className="px-4 py-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium">Equação</h2>
              {seeksModel ? (
                <span className="text-sm text-muted">Chegar a ela faz parte do problema</span>
              ) : (
              <select
                aria-label="Modelo"
                value={preset?.id ?? ""}
                onChange={(event) => applyPreset(event.target.value)}
                className="h-8 min-w-0 rounded border border-control bg-surface px-2 text-sm"
              >
                <option value="" disabled>
                  Equação própria
                </option>
                {PRESET_GROUPS.map(({ id: group, label }) => (
                  <optgroup key={group} label={label}>
                    {PRESETS.filter((p) => presetGroup(p) === group).map(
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
              )}
            </div>
            <EquationEditor lab={lab}>
              <Button size="sm" onClick={() => setDialog("write")}>
                <PenLine size={14} aria-hidden="true" />
                Escrever equação à mão
              </Button>
            </EquationEditor>
            {preset && !withheld && <p className="text-sm text-muted">{preset.note}</p>}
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
                check: (chosen) => {
                  // A curva da solução só aparece nesta vista. A de um sistema não é desenhada.
                  if (!lab.equation?.second) update({ view: "evolution" });
                  attempt.check(chosen);
                },
              }}
              hint={
                attempt.isReady && lab.equation
                  ? `${checkableHint(lab.equation)}${lab.equation.second ? "" : " A solução também aparece no gráfico."}`
                  : "Para conferir os passos, escreva no campo Equação o que você está resolvendo, com a derivada."
              }
            />
          </div>
        </section>
        <section
          aria-label="Laboratório gráfico"
          className="min-w-0 border border-border lg:overflow-y-auto"
        >
          <GraphPanel lab={lab} attempt={attempt.curve} withheld={withheld} />
        </section>
      </div>
      {dialog === "write" && (
        <HandwritingDialog
          purpose="equation"
          onClose={() => setDialog(null)}
          onUse={(latex) => {
            setDialog(null);
            update({ latex: placeReading(lab.snapshot.latex, latex) });
          }}
        />
      )}
      {dialog === "send" && user && classroom && report && (
        <SendDialog
          user={user}
          classroom={classroom}
          exercise={exercise}
          correcting={correcting}
          title={report.title}
          compose={(kind, text) => {
            const params_json = JSON.stringify(paramsOf(lab.snapshot));
            return composeStudy(
              report,
              { equation_latex: lab.snapshot.latex, params_json },
              kind,
              text,
            );
          }}
          onClose={() => setDialog(null)}
          onSent={(submission) => {
            draft.finish();
            setDialog(null);
            onSent?.(submission);
          }}
        />
      )}
      {dialog === "save" && user && classroom && report && (
        <SaveGraphDialog
          user={user}
          classroom={classroom}
          exercise={exercise}
          report={report}
          study={{ confirmed_latex: lab.snapshot.latex, ...graphConfigOf(lab.snapshot) }}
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
