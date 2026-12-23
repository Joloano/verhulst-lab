import { lazy, Suspense, useState, useSyncExternalStore } from "react";

import { AccountDialog } from "./account/AccountDialog";
import { FirstAccess } from "./account/FirstAccess";
import { fetchMe } from "./api/account";
import { listClassrooms, type User } from "./api/classrooms";
import { listConversations } from "./api/conversations";
import { refreshSession } from "./api/client";
import { session } from "./api/session";
import { AuthScreen } from "./auth/AuthScreen";
import { ResetPassword } from "./auth/ResetPassword";
import { useResetToken } from "./auth/resetLink";
import { ClassroomDialog } from "./classroom/ClassroomDialog";
import { type Section, TopBar } from "./classroom/TopBar";
import { HelpDialog } from "./help/HelpDialog";
import { HEAT, WAVE } from "./field/snapshot";
import { BLANK_SEED, type StudioSeed } from "./studio/seed";
import { Students } from "./students/Students";
import { Button } from "./ui/Button";
import { notify, ToastRegion } from "./ui/toast";
import { usePolling, useResource } from "./ui/hooks";
import { LoadError, Loading } from "./ui/LoadState";

const Mural = lazy(() => import("./mural/Mural").then((m) => ({ default: m.Mural })));
const Lessons = lazy(() => import("./learn/Lessons").then((m) => ({ default: m.Lessons })));
const Doubts = lazy(() => import("./doubts/Doubts").then((m) => ({ default: m.Doubts })));
const FieldStudio = lazy(() =>
  import("./field/FieldStudio").then((m) => ({ default: m.FieldStudio })),
);
const Library = lazy(() => import("./library/Library").then((m) => ({ default: m.Library })));
const Notebooks = lazy(() =>
  import("./notebook/Notebooks").then((m) => ({ default: m.Notebooks })),
);
const Rounds = lazy(() => import("./rounds/Rounds").then((m) => ({ default: m.Rounds })));
const Studio = lazy(() => import("./studio/Studio").then((m) => ({ default: m.Studio })));

const CLASSROOM_KEY = "verhulst.classroom";

function subscribeHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const NAMES: readonly string[] = ["rodadas", "mural", "estudio", "campo", "graficos", "duvidas", "caderno", "alunos"] satisfies Section[];
function readSection(): Section {
  const name = window.location.hash.slice(1);
  return NAMES.includes(name) ? (name as Section) : "aulas";
}
const goTo = (section: Section) => {
  window.location.hash = section;
};

function Workspace({ user, onUserChanged }: { user: User; onUserChanged: () => void }) {
  const requested = useSyncExternalStore(subscribeHash, readSection);
  const { data: classrooms, error, loading, reload } = useResource("classrooms", listClassrooms);
  const [activeId, setActiveId] = useState(() => localStorage.getItem(CLASSROOM_KEY));
  const [adding, setAdding] = useState(false);
  const [helping, setHelping] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [source, setSource] = useState<{ seed: StudioSeed; key: number } | null>(null);
  const [fieldSource, setFieldSource] = useState<{ seed: StudioSeed; key: number } | null>(null);
  const [homeVersion, setHomeVersion] = useState(0);
  const [feedVersion, setFeedVersion] = useState(0);
  const classroom = classrooms?.find((c) => c.id === activeId) ?? classrooms?.[0] ?? null;
  // A aba Alunos só existe nas turmas do próprio professor.
  const isOwner = classroom?.professor.id === user.id;
  const section = requested === "alunos" && classroom && !isOwner ? "aulas" : requested;
  const doubts = useResource(classroom && `conversations:${classroom.id}`, () =>
    listConversations(classroom?.id ?? ""),
  );
  usePolling(doubts.reload, 30_000);
  const unread = doubts.data?.reduce((total, c) => total + c.unread, 0) ?? 0;
  const [question, setQuestion] = useState<{ text: string; key: number } | null>(null);
  const [studioOpened, setStudioOpened] = useState(section === "estudio");
  if (section === "estudio" && !studioOpened) setStudioOpened(true);

  function selectClassroom(id: string) {
    localStorage.setItem(CLASSROOM_KEY, id);
    setActiveId(id);
    setSource(null);
    setQuestion(null);
    setFieldSource(null);
  }

  function openInStudio(seed: StudioSeed) {
    if (seed.field) {
      setFieldSource((current) => ({ seed, key: (current?.key ?? 0) + 1 }));
      goTo("campo");
      return;
    }
    setSource((current) => ({ seed, key: (current?.key ?? 0) + 1 }));
    goTo("estudio");
  }

  return (
    <div className="min-h-screen lg:flex lg:h-screen lg:flex-col">
      <TopBar
        user={user}
        classrooms={classrooms ?? []}
        classroom={classroom}
        section={section}
        unread={unread}
        onSection={(next) => {
          setQuestion(null);
          goTo(next);
        }}
        onClassroom={selectClassroom}
        onAddClassroom={() => setAdding(true)}
        onHome={() => setHomeVersion((n) => n + 1)}
        onHelp={() => setHelping(true)}
        onAccount={() => setAccountOpen(true)}
      />
      {/* `relative` contém os textos ocultos, que senão fariam a página inteira rolar. */}
      <main className="relative min-h-0 lg:flex-1 lg:overflow-y-auto">
        <Suspense fallback={<Loading />}>
          {/* Depois de aberto, continua montado para não perder a resolução ao ver o mural. */}
          {studioOpened && !loading && (
            <div hidden={section !== "estudio"} className="lg:h-full">
              <Studio
                key={`${classroom?.id}:${source?.key ?? 0}`}
                user={user}
                classroom={classroom ?? undefined}
                {...(source ? { seed: source.seed } : {})}
                onOpenField={(model) =>
                  openInStudio({ ...BLANK_SEED, field: model === "heat" ? HEAT : WAVE })
                }
                onGraphSaved={() => {
                  notify("Gráfico salvo na biblioteca da turma.");
                  goTo("graficos");
                }}
                onSent={() => {
                  setFeedVersion((n) => n + 1);
                  notify("Solução publicada no mural.");
                  setSource((current) => ({ seed: BLANK_SEED, key: (current?.key ?? 0) + 1 }));
                  goTo("mural");
                }}
              />
            </div>
          )}
          {section !== "estudio" && (
            <>
              {loading && <Loading label="Carregando turmas…" />}
              {error && <LoadError message={error} onRetry={reload} />}
              {classrooms?.length === 0 && (
                <div className="m-4 max-w-md space-y-3 border border-border bg-surface p-6 text-sm">
                  <h2 className="text-lg font-semibold">Comece por uma turma</h2>
                  <p>
                    {user.role === "PROFESSOR"
                      ? "Crie a turma e envie o código de convite aos alunos."
                      : "Peça ao professor o código de convite e entre na turma."}
                  </p>
                  <Button variant="primary" onClick={() => setAdding(true)}>
                    {user.role === "PROFESSOR" ? "Criar turma" : "Entrar com código"}
                  </Button>
                </div>
              )}
              {classroom && isOwner && section === "alunos" && (
                <Students key={classroom.id} classroom={classroom} />
              )}
              {classroom && section === "graficos" && (
                <Library
                  key={classroom.id}
                  user={user}
                  classroom={classroom}
                  onOpenInStudio={openInStudio}
                />
              )}
              {classroom && section === "aulas" && (
                <Lessons
                  key={`${classroom.id}:${homeVersion}`}
                  user={user}
                  classroom={classroom}
                  onOpenStudio={() => goTo("estudio")}
                />
              )}
              {classroom && section === "duvidas" && doubts.data && (
                <Doubts
                  key={`${classroom.id}:${question?.key ?? 0}`}
                  user={user}
                  classroom={classroom}
                  conversations={doubts.data}
                  {...(question ? { opening: question.text } : {})}
                  onChanged={doubts.reload}
                />
              )}
              {classroom && section === "duvidas" && !doubts.data && doubts.error && (
                <LoadError message={doubts.error} onRetry={doubts.reload} />
              )}
              {classroom && section === "campo" && (
                <FieldStudio
                  key={`${classroom.id}:${fieldSource?.key ?? 0}`}
                  user={user}
                  classroom={classroom}
                  seed={fieldSource?.seed ?? BLANK_SEED}
                  onLeave={() => goTo("estudio")}
                  onSent={() => {
                    setFieldSource(null);
                    setFeedVersion((n) => n + 1);
                    notify("Solução publicada no mural.");
                    goTo("mural");
                  }}
                />
              )}
              {classroom && section === "caderno" && (
                <Notebooks key={classroom.id} user={user} classroom={classroom} />
              )}
              {classroom && section === "rodadas" && (
                <Rounds
                  key={classroom.id}
                  user={user}
                  classroom={classroom}
                  onOpenInStudio={openInStudio}
                />
              )}
              {classroom && section === "mural" && (
                <Mural
                  key={`${classroom.id}:${feedVersion}`}
                  user={user}
                  classroom={classroom}
                  onOpenInStudio={openInStudio}
                  onAsk={(title) => {
                    setQuestion((last) => ({
                      text: `Sobre o exercício **${title.replace(/[\\`*_[\]<>$]/g, "\\$&")}**:`,
                      key: (last?.key ?? 0) + 1,
                    }));
                    goTo("duvidas");
                  }}
                />
              )}
            </>
          )}
        </Suspense>
      </main>
      <ToastRegion />
      {helping && <HelpDialog role={user.role} onClose={() => setHelping(false)} />}
      {accountOpen && (
        <AccountDialog
          user={user}
          onClose={() => setAccountOpen(false)}
          onUpdated={() => {
            setAccountOpen(false);
            onUserChanged();
          }}
        />
      )}
      {adding && (
        <ClassroomDialog
          user={user}
          onClose={() => setAdding(false)}
          onReady={(created) => {
            setAdding(false);
            notify(`Você está na turma ${created.title}.`);
            selectClassroom(created.id);
            reload();
          }}
        />
      )}
    </div>
  );
}

function SignedIn() {
  const { data: user, error, reload } = useResource("me", fetchMe);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!user) return <Loading />;
  if (user.must_change_password) return <FirstAccess user={user} onReady={reload} />;
  return <Workspace user={user} onUserChanged={reload} />;
}

/** Ao reabrir a página, recupera o acesso pelo cookie antes de decidir entre login e sistema. */
function RestoreSession() {
  const { error, reload } = useResource("restore", refreshSession);
  return error ? <LoadError message={error} onRetry={reload} /> : <Loading />;
}

export function App() {
  const status = useSyncExternalStore(session.subscribe, session.status);
  const [resetToken, forgetToken] = useResetToken();
  const [notice, setNotice] = useState<string>();
  if (resetToken !== null) {
    return (
      <ResetPassword
        key={resetToken}
        token={resetToken}
        onCancel={forgetToken}
        onDone={() => {
          setNotice("Senha trocada. Entre com a nova.");
          forgetToken();
        }}
      />
    );
  }
  if (status === "restoring") return <RestoreSession />;
  return status === "in" ? <SignedIn /> : <AuthScreen notice={notice} />;
}
