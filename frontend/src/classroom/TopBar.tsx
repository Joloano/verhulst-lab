import { CircleHelp, CircleUser, LogOut, Plus } from "lucide-react";
import type { Classroom, User } from "../api/classrooms";
import { signOut } from "../api/account";
import { Brand } from "../ui/Brand";
import { Tabs } from "../ui/Tabs";
import { InviteCode } from "./InviteCode";

export type Section = "aulas" | "mural" | "estudio" | "graficos" | "alunos";

const SECTIONS: readonly { id: Section; label: string }[] = [
  { id: "aulas", label: "Aulas" },
  { id: "mural", label: "Mural" },
  { id: "estudio", label: "Estúdio" },
  { id: "graficos", label: "Biblioteca de Gráficos" },
];
const STUDENTS = { id: "alunos", label: "Alunos" } as const;

interface Props {
  user: User;
  classrooms: Classroom[];
  classroom: Classroom | null;
  section: Section;
  onSection: (section: Section) => void;
  onClassroom: (id: string) => void;
  onAddClassroom: () => void;
  onHelp: () => void;
  onAccount: () => void;
}

const barButton =
  "inline-flex h-8 items-center gap-1.5 rounded px-2 text-sm whitespace-nowrap pointer-coarse:min-h-11 hover:bg-wood-dark";

export function TopBar(props: Props) {
  const { user, classrooms, classroom, section, onSection, onClassroom, onAddClassroom } = props;
  const addLabel = user.role === "PROFESSOR" ? "Nova turma" : "Entrar em turma";
  const sections = classroom?.professor.id === user.id ? [...SECTIONS, STUDENTS] : SECTIONS;
  return (
    <header className="z-10 flex min-h-12 flex-wrap lg:sticky lg:top-0 items-center gap-x-4 border-b-4 border-wood-dark bg-wood px-4 text-chalk on-dark">
      <h1 className="flex h-12 items-center">
        <Brand />
      </h1>
      <div className="order-1 flex h-12 w-full min-w-0 items-center gap-2 sm:w-auto lg:order-none">
        {classroom && (
          <>
            <select
              aria-label="Turma"
              value={classroom.id}
              onChange={(event) => onClassroom(event.target.value)}
              className="h-8 max-w-52 min-w-0 flex-1 truncate rounded border border-transparent bg-surface px-2 text-sm font-medium text-text"
            >
              {classrooms.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
            <InviteCode code={classroom.invite_code} />
          </>
        )}
        <button type="button" onClick={onAddClassroom} className={barButton}>
          <Plus size={16} aria-hidden="true" />
          {addLabel}
        </button>
      </div>
      <div className="order-2 min-w-0 lg:order-none">
        <Tabs inverse label="Seções" options={sections} value={section} onChange={onSection} />
      </div>
      <div className="ml-auto flex h-12 items-center gap-1 lg:order-last">
        <button type="button" onClick={props.onHelp} className={barButton}>
          <CircleHelp size={16} aria-hidden="true" />
          Ajuda
        </button>
        <button
          type="button"
          onClick={props.onAccount}
          className={barButton}
          title={user.name}
          aria-label="Minha conta"
        >
          <CircleUser size={16} aria-hidden="true" />
          <span className="sm:hidden">Conta</span>
          <span className="max-sm:hidden">Minha conta</span>
        </button>
        <button type="button" onClick={() => void signOut()} className={barButton}>
          <LogOut size={16} aria-hidden="true" />
          Sair
        </button>
      </div>
    </header>
  );
}
