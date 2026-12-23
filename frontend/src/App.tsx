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
import { Students } from "./students/Students";
import { studioPath, type StudioSource } from "./studio/source";
import { Workbench } from "./studio/Workbench";
import { Button } from "./ui/Button";
import { notify, ToastRegion } from "./ui/toast";
import { usePolling, useResource } from "./ui/hooks";
import { LoadError, Loading } from "./ui/LoadState";

const Mural = lazy(() => import("./mural/Mural").then((m) => ({ default: m.Mural })));
const Lessons = lazy(() => import("./learn/Lessons").then((m) => ({ default: m.Lessons })));
const Doubts = lazy(() => import("./doubts/Doubts").then((m) => ({ default: m.Doubts })));
const Library = lazy(() => import("./library/Library").then((m) => ({ default: m.Library })));
const Notebooks = lazy(() =>
  import("./notebook/Notebooks").then((m) => ({ default: m.Notebooks })),
);
const Rounds = lazy(() => import("./rounds/Rounds").then((m) => ({ default: m.Rounds })));

const CLASSROOM_KEY = "verhulst.classroom";

function subscribeHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const NAMES: readonly string[] = ["rodadas", "mural", "estudio", "graficos", "duvidas", "caderno", "alunos"] satisfies Section[];
const readHash = () => window.location.hash.slice(1);
/** `#mural` ou, no Estúdio, também o que está aberto: `#estudio/exercicio/<id>`. */
function parseHash(hash: string): { section: Section; path: string } {
  const [name = "", ...rest] = hash.split("/");
  return { section: NAMES.includes(name) ? (name as Section) : "aulas", path: rest.join("/") };
}
const goTo = (section: Section, path = "") => {
  window.location.hash = path ? `${section}/${path}` : section;
};

function Workspace({ user, onUserChanged }: { user: User; onUserChanged: () => void }) {
  const { section: requested, path } = parseHash(useSyncExternalStore(subscribeHash, readHash));
  const { data: classrooms, error, loading, reload } = useResource("classrooms", listClassrooms);
  const [activeId, setActiveId] = useState(() => localStorage.getItem(CLASSROOM_KEY));
  const [adding, setAdding] = useState(false);
  const [helping, setHelping] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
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
  /** O que está aberto no Estúdio, mesmo com outra seção à vista; `null` se nada. */
  const [work, setWork] = useState(section === "estudio" ? path : null);
  if (section === "estudio" && work !== path) setWork(path);

  function showClassroom(id: string) {
    localStorage.setItem(CLASSROOM_KEY, id);
    setActiveId(id);
    setQuestion(null);
  }

  function selectClassroom(id: string) {
    showClassroom(id);
    // O exercício aberto é da outra turma.
    setWork(null);
    if (section === "estudio") goTo("estudio");
  }

  const openInStudio = (source: StudioSource) => goTo("estudio", studioPath(source));
  /** A aba volta ao trabalho em andamento. */
  const showSection = (next: Section) => goTo(next, next === "estudio" ? (work ?? "") : "");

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
          showSection(next);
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
          {work !== null && classrooms && (
            <div hidden={section !== "estudio"} className="lg:h-full">
              <Workbench
                key={work}
                path={work}
                user={user}
                classroom={classroom ?? undefined}
                onOpen={openInStudio}
                onClassroom={(id) => {
                  showClassroom(id);
                  // Turma em que a pessoa entrou por outra aba.
                  if (!classrooms.some((c) => c.id === id)) reload();
                }}
                onGraphSaved={() => {
                  notify("Gráfico salvo na biblioteca da turma.");
                  goTo("graficos");
                }}
                onSent={() => {
                  setFeedVersion((n) => n + 1);
                  notify("Solução publicada no mural.");
                  setWork(null);
                  goTo("mural");
                }}
              />
            </div>
          )}
          {loading && <Loading label="Carregando turmas…" />}
          {error && (section !== "estudio" || !classrooms) && (
            <LoadError message={error} onRetry={reload} />
          )}
          {section !== "estudio" && (
            <>
              {classrooms?.length === 0 && section !== "caderno" && (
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
                  onOpenStudio={() => showSection("estudio")}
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
              {/* O caderno é da pessoa: abre até para quem não está em nenhuma turma. */}
              {classrooms && section === "caderno" && (
                <Notebooks key={classroom?.id} user={user} classroom={classroom} />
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
