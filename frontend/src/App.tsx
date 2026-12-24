import { Archive } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AccountDialog } from "./account/AccountDialog";
import { FirstAccess } from "./account/FirstAccess";
import { beforeSignOut, fetchMe } from "./api/account";
import { type Classroom, listClassrooms, type User } from "./api/classrooms";
import { listConversations } from "./api/conversations";
import { listMyNotebooks } from "./api/notebooks";
import { refreshSession } from "./api/client";
import { session } from "./api/session";
import { AuthScreen } from "./auth/AuthScreen";
import { ResetPassword } from "./auth/ResetPassword";
import { useResetToken } from "./auth/resetLink";
import { ClassroomDialog } from "./classroom/ClassroomDialog";
import { ClassroomSettings } from "./classroom/ClassroomSettings";
import { ReadOnly } from "./classroom/readOnly";
import { type Section, TopBar } from "./classroom/TopBar";
import { HelpDialog } from "./help/HelpDialog";
import { formatDay } from "./mural/format";
import { Students } from "./students/Students";
import { sendLeftovers } from "./studio/draft";
import { studioPath, type StudioSource } from "./studio/source";
import { Workbench } from "./studio/Workbench";
import { Button } from "./ui/Button";
import { notify, ToastRegion } from "./ui/toast";
import { usePolling, useResource } from "./ui/hooks";
import { LoadError, Loading } from "./ui/LoadState";
import { lazyPage, Part } from "./ui/parts";

const Mural = lazyPage("mural", async () => (await import("./mural/Mural")).Mural);
const Lessons = lazyPage("aulas", async () => (await import("./learn/Lessons")).Lessons);
const Doubts = lazyPage("duvidas", async () => (await import("./doubts/Doubts")).Doubts);
const Library = lazyPage("graficos", async () => (await import("./library/Library")).Library);
const Notebooks = lazyPage("caderno", async () => (await import("./notebook/Notebooks")).Notebooks);
const Rounds = lazyPage("rodadas", async () => (await import("./rounds/Rounds")).Rounds);

const CLASSROOM_KEY = "verhulst.classroom";

function subscribeHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const NAMES: readonly string[] = [
  "rodadas",
  "mural",
  "estudio",
  "graficos",
  "duvidas",
  "caderno",
  "turma",
] satisfies Section[];
const readHash = () => window.location.hash.slice(1);
/**
 * `#mural` ou, no Estúdio, também o que está aberto: `#estudio/exercicio/<id>`. Nas outras seções,
 * um link de e-mail traz a turma: `#rodadas/<id>`.
 */
function parseHash(hash: string): { section: Section; path: string } {
  const [name = "", ...rest] = hash.split("/");
  return { section: NAMES.includes(name) ? (name as Section) : "aulas", path: rest.join("/") };
}
/** Sem escolha feita, abre a mais recente em uso; arquivada, só se não houver outra. */
const firstOf = (classrooms: Classroom[]) =>
  classrooms.find((c) => !c.archived_at) ?? classrooms[0] ?? null;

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
  const classroom = classrooms?.find((c) => c.id === activeId) ?? firstOf(classrooms ?? []);
  // A aba Turma só existe nas turmas do próprio professor.
  const isOwner = classroom?.professor.id === user.id;
  const section = requested === "turma" && classroom && !isOwner ? "aulas" : requested;
  const doubts = useResource(classroom && `conversations:${classroom.id}`, () =>
    listConversations(classroom?.id ?? ""),
  );
  const notebooks = useResource("notebooks:mine", listMyNotebooks);
  usePolling(() => {
    doubts.reload();
    notebooks.reload();
  }, 30_000);
  // O computador pode ser o do laboratório: nenhum rascunho deve ficar só nele.
  useEffect(() => beforeSignOut(() => sendLeftovers(user.id)), [user.id]);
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

  function leaveDeleted(id: string) {
    const next = firstOf((classrooms ?? []).filter((c) => c.id !== id));
    if (next) selectClassroom(next.id);
    reload();
  }

  const linked = section === "estudio" ? "" : path;
  useEffect(() => {
    if (!linked || !classrooms) return;
    if (classrooms.some((c) => c.id === linked)) selectClassroom(linked);
    window.location.replace(`#${section}`);
    // eslint-disable-next-line
  }, [linked, classrooms]);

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
        feedbacks={notebooks.data?.filter((n) => n.feedback_unread).length ?? 0}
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
      {classroom?.archived_at && section !== "caderno" && (
        <aside
          aria-label="Situação da turma"
          className="flex items-center gap-2 border-b border-border bg-surface px-4 py-2 text-sm"
        >
          <Archive size={16} aria-hidden="true" className="shrink-0 text-accent" />
          Turma arquivada em {formatDay(classroom.archived_at)}, só para leitura.
        </aside>
      )}
      {/* `relative` contém os textos ocultos, que senão fariam a página inteira rolar. */}
      <main className="relative min-h-0 lg:flex-1 lg:overflow-y-auto">
        <ReadOnly value={Boolean(classroom?.archived_at)}>
          {/* Depois de aberto, continua montado para não perder a resolução ao ver o mural. */}
          {work !== null && classrooms && (
            <div hidden={section !== "estudio"} className="lg:h-full">
              <Part key={work}>
                <Workbench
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
                  onSent={({ edited_at }) => {
                    setFeedVersion((n) => n + 1);
                    notify(edited_at ? "Correção salva." : "Solução publicada no mural.");
                    setWork(null);
                    goTo("mural");
                  }}
                />
              </Part>
            </div>
          )}
          {loading && <Loading label="Carregando turmas…" />}
          {error && (section !== "estudio" || !classrooms) && (
            <LoadError message={error} onRetry={reload} />
          )}
          {section !== "estudio" && (
            <Part key={section}>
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
              {classroom && isOwner && section === "turma" && (
                <div key={classroom.id} className="max-w-6xl space-y-3 p-3 lg:space-y-4 lg:p-4">
                  <ClassroomSettings
                    classroom={classroom}
                    onChanged={reload}
                    onDeleted={() => leaveDeleted(classroom.id)}
                  />
                  <Students classroom={classroom} />
                </div>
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
                <Notebooks key={classroom?.id} user={user} classroom={classroom} mine={notebooks} />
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
            </Part>
          )}
        </ReadOnly>
      </main>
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

function Screen() {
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

/** Os avisos ficam fora da tela: um deles pode ser sobre a que acabou de fechar. */
export const App = () => (
  <>
    <Screen />
    <ToastRegion />
  </>
);
