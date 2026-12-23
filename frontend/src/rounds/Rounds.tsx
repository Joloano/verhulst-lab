import {
  CalendarClock,
  Lock,
  LockOpen,
  MapPin,
  Pencil,
  Presentation as Play,
  Trash2,
  Upload,
} from "lucide-react";
import { useState } from "react";

import type { Author, Classroom, Exercise, User } from "../api/classrooms";
import { type Delivery, deleteRound, listRounds, type Round, updateRound } from "../api/rounds";
import { ExerciseDialog } from "../mural/ExerciseDialog";
import { formatDate } from "../mural/format";
import { UploadDialog } from "../mural/UploadDialog";
import type { StudioSource } from "../studio/source";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import { Presentation } from "./Presentation";
import { RoundDialog } from "./RoundDialog";

interface Props {
  user: User;
  classroom: Classroom;
  onOpenInStudio: (source: StudioSource) => void;
}

type Open =
  | { type: "round"; round?: Round }
  | { type: "exercise"; round: Round }
  | { type: "delete" | "close"; round: Round }
  | { type: "present"; submissionId: string; exercise: Exercise }
  | { type: "upload"; exercise: Exercise }
  | null;

const DAY = 86_400_000;
function timeLeft(deadline: string): string {
  const left = new Date(deadline).getTime() - Date.now();
  if (left > DAY) {
    const days = Math.floor(left / DAY);
    return days === 1 ? "falta 1 dia" : `faltam ${days} dias`;
  }
  const hours = Math.max(1, Math.ceil(left / 3_600_000));
  return hours === 1 ? "falta menos de 1 hora" : `faltam ${hours} horas`;
}

function Meeting({ round }: { round: Round }) {
  if (!round.meeting_at && !round.meeting_place) return null;
  const isLink = /^https:\/\//.test(round.meeting_place);
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
      <MapPin size={15} aria-hidden="true" className="text-muted" />
      <span>
        {["Encontro para dúvidas", round.meeting_at && formatDate(round.meeting_at)]
          .filter(Boolean)
          .join(": ")}
        {round.meeting_place && !isLink && `, ${round.meeting_place}`}
      </span>
      {isLink && (
        <a
          href={round.meeting_place}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-accent underline"
        >
          Entrar no encontro
        </a>
      )}
    </p>
  );
}

function Deliveries(props: {
  round: Round;
  exercise: Exercise;
  user: User;
  students: Author[];
  onPresent: (delivery: Delivery) => void;
}) {
  const { round, exercise, user, students, onPresent } = props;
  const deliveries = round.deliveries.filter((d) => d.exercise_id === exercise.id);
  const missing = students.filter((s) => !deliveries.some((d) => d.author.id === s.id));
  return (
    <div className="mt-2 text-sm">
      {deliveries.length > 0 ? (
        <ul aria-label={`Soluções de ${exercise.title}`} className="divide-y divide-border">
          {deliveries.map((delivery) => (
            <li key={delivery.submission_id} className="flex flex-wrap items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {delivery.author.id === user.id ? "Você" : delivery.author.name}
                </span>
                <span className="text-muted">
                  {" "}
                  entregou em {formatDate(delivery.created_at)}
                  {delivery.late && ", após o prazo"}
                </span>
              </span>
              <Button
                size="sm"
                aria-label={`Apresentar a solução de ${delivery.author.name}`}
                onClick={() => onPresent(delivery)}
              >
                <Play size={14} aria-hidden="true" />
                {delivery.author.id === user.id && round.is_open ? "Ensaiar" : "Apresentar"}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">
          {round.is_open && students.length === 0
            ? "Você ainda não entregou."
            : "Nenhuma solução entregue."}
        </p>
      )}
      {missing.length > 0 && (
        <p className="mt-1 text-muted">
          {round.is_open ? "Ainda sem entrega" : "Não entregaram"}:{" "}
          {missing.map((s) => s.name).join(", ")}
        </p>
      )}
    </div>
  );
}

export function Rounds({ user, classroom, onOpenInStudio }: Props) {
  const { data, error, loading, reload } = useResource(`rounds:${classroom.id}`, () =>
    listRounds(classroom.id),
  );
  const [open, setOpen] = useState<Open>(null);
  const action = useAction();
  const isTeacher = classroom.professor.id === user.id;

  function done(message: string) {
    setOpen(null);
    notify(message);
    reload();
  }

  if (loading) return <Loading label="Carregando rodadas…" />;
  if (!data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;
  const numbered = data.rounds.map((round, i) => ({ round, number: i + 1 })).reverse();
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 lg:p-4">
      <header className="border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xl font-semibold">Rodadas de problemas</h2>
        <p className="mt-1 text-sm text-muted">
          {isTeacher
            ? "Proponha problemas com um prazo. Até lá, cada um resolve por conta própria; depois, as soluções abrem juntas e são apresentadas à turma."
            : "Resolva por conta própria até o prazo. Depois, as soluções abrem juntas, e você apresenta a sua à turma, destacando a teoria que usou."}
        </p>
        {isTeacher && (
          <Button variant="primary" className="mt-3" onClick={() => setOpen({ type: "round" })}>
            Nova rodada
          </Button>
        )}
      </header>

      {numbered.length === 0 && (
        <p className="border border-border bg-surface p-4 text-sm text-muted">
          {isTeacher
            ? "Nenhuma rodada ainda. Crie a primeira e adicione os problemas."
            : "O professor ainda não abriu nenhuma rodada."}
        </p>
      )}

      {numbered.map(({ round }) => (
        <section
          key={round.id}
          aria-label={round.title}
          className="border border-border bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-semibold">{round.title}</h3>
              {round.focus && <p className="text-sm">Teoria em foco: {round.focus}</p>}
              <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                {round.is_open ? (
                  <>
                    <Lock size={15} aria-hidden="true" className="text-accent" />
                    Soluções em sigilo até {formatDate(round.deadline)}, {timeLeft(round.deadline)}
                  </>
                ) : (
                  <>
                    <LockOpen size={15} aria-hidden="true" className="text-accent" />
                    Encerrada em {formatDate(round.deadline)}. Hora de apresentar
                  </>
                )}
              </p>
              <Meeting round={round} />
            </div>
            {isTeacher && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setOpen({ type: "round", round })}>
                  <Pencil size={14} aria-hidden="true" />
                  Editar<span className="sr-only"> {round.title}</span>
                </Button>
                {round.is_open && (
                  <Button size="sm" onClick={() => setOpen({ type: "close", round })}>
                    <CalendarClock size={14} aria-hidden="true" />
                    Encerrar agora
                  </Button>
                )}
                <Button size="sm" onClick={() => setOpen({ type: "delete", round })}>
                  <Trash2 size={14} aria-hidden="true" />
                  Excluir<span className="sr-only"> {round.title}</span>
                </Button>
              </div>
            )}
          </div>

          {round.exercises.length === 0 && (
            <p className="mt-3 text-sm text-muted">Sem problemas por enquanto.</p>
          )}
          <ol className="mt-3 space-y-3">
            {round.exercises.map((exercise, i) => (
              <li key={exercise.id} className="border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="min-w-0 flex-1 font-medium">
                    <span className="num text-muted">{i + 1}.</span> {exercise.title}
                  </h4>
                  <Button
                    size="sm"
                    variant={isTeacher || !round.is_open ? "secondary" : "primary"}
                    onClick={() => onOpenInStudio({ kind: "exercicio", id: exercise.id })}
                  >
                    Resolver no Estúdio
                  </Button>
                  {!isTeacher && (
                    <Button size="sm" onClick={() => setOpen({ type: "upload", exercise })}>
                      <Upload size={14} aria-hidden="true" />
                      Enviar foto ou PDF
                    </Button>
                  )}
                </div>
                <Deliveries
                  round={round}
                  exercise={exercise}
                  user={user}
                  students={data.students}
                  onPresent={({ submission_id }) =>
                    setOpen({ type: "present", submissionId: submission_id, exercise })
                  }
                />
              </li>
            ))}
          </ol>
          {isTeacher && (
            <Button className="mt-3" onClick={() => setOpen({ type: "exercise", round })}>
              Adicionar problema
            </Button>
          )}
        </section>
      ))}

      {open?.type === "round" && (
        <RoundDialog
          classroomId={classroom.id}
          round={open.round}
          number={data.rounds.length + 1}
          onClose={() => setOpen(null)}
          onSaved={() => done(open.round ? "Rodada atualizada." : "Rodada criada. Adicione os problemas.")}
        />
      )}
      {open?.type === "exercise" && (
        <ExerciseDialog
          classroomId={classroom.id}
          roundId={open.round.id}
          onClose={() => setOpen(null)}
          onSaved={() => done("Problema adicionado à rodada.")}
        />
      )}
      {open?.type === "upload" && (
        <UploadDialog
          user={user}
          classroom={classroom}
          exercise={open.exercise}
          onClose={() => setOpen(null)}
          onSent={({ sealed_until }) =>
            done(
              sealed_until
                ? `Solução entregue. Os colegas a veem a partir de ${formatDate(sealed_until)}.`
                : "Solução entregue.",
            )
          }
        />
      )}
      {open?.type === "present" && (
        <Presentation
          submissionId={open.submissionId}
          exercise={open.exercise}
          onClose={() => setOpen(null)}
        />
      )}
      {(open?.type === "delete" || open?.type === "close") && (
        <Dialog
          title={open.type === "delete" ? "Excluir rodada" : "Encerrar rodada agora"}
          onClose={() => setOpen(null)}
        >
          <p className="mb-4 text-sm">
            {open.type === "delete"
              ? `Os problemas e as soluções de ${open.round.title} continuam no Mural, sem prazo. As soluções ficam visíveis à turma.`
              : `As soluções de ${open.round.title} abrem agora para toda a turma.`}
          </p>
          <FormError message={action.error} />
          <div className="mt-3 flex gap-2">
            <Button
              variant={open.type === "delete" ? "danger" : "primary"}
              disabled={action.pending}
              onClick={() =>
                void action.run(async () => {
                  if (open.type === "delete") {
                    await deleteRound(open.round.id);
                    done("Rodada excluída.");
                    return;
                  }
                  const { title, focus, meeting_at, meeting_place } = open.round;
                  const deadline = new Date().toISOString();
                  await updateRound(open.round.id, {
                    title, focus, meeting_at, meeting_place, deadline,
                  });
                  done("Rodada encerrada. As soluções estão abertas.");
                })
              }
            >
              {open.type === "delete" ? "Excluir rodada" : "Encerrar e abrir soluções"}
            </Button>
            <Button onClick={() => setOpen(null)}>Cancelar</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
