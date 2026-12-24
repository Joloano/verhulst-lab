import type { ReactNode } from "react";

import { CircleHelp, CircleUser, LogOut, Plus } from "lucide-react";
import type { Classroom, User } from "../api/classrooms";
import { signOut } from "../api/account";
import { Brand } from "../ui/Brand";
import { Tabs } from "../ui/Tabs";
import { InviteCode } from "./InviteCode";

export type Section = "aulas" | "rodadas" | "duvidas" | "caderno" | "mural" | "estudio" | "graficos" | "turma";

// Entre 1024 e 1600 px (`lg:max-bar`), textos mais curtos mantêm a barra em uma linha.
const SECTIONS: readonly { id: Section; label: ReactNode }[] = [
  { id: "aulas", label: "Aulas" },
  { id: "rodadas", label: "Rodadas" },
  { id: "mural", label: "Mural" },
  { id: "estudio", label: "Estúdio" },
  {
    id: "graficos",
    label: (
      <>
        <span className="max-sm:hidden lg:max-bar:hidden">Biblioteca de </span>Gráficos
      </>
    ),
  },
];
const OWN = { id: "turma", label: "Turma" } as const;

/** Aba com o número do que a pessoa ainda não abriu, dito por extenso a quem usa leitor de tela. */
function CountedLabel(props: { label: string; count: number; one: string; many: string }) {
  const { label, count, one, many } = props;
  return (
    <>
      {label}{" "}
      {count > 0 && (
        <span className="num rounded-full bg-chalk-yellow px-1.5 py-0.5 text-xs font-medium text-wood-dark">
          {count > 99 ? "99+" : count} <span className="sr-only">{count === 1 ? one : many}</span>
        </span>
      )}
    </>
  );
}

interface Props {
  user: User;
  classrooms: Classroom[];
  classroom: Classroom | null;
  section: Section;
  /** Mensagens não lidas no espaço de dúvidas. */
  unread: number;
  /** Devolutivas de caderno que a pessoa ainda não abriu. */
  feedbacks: number;
  onSection: (section: Section) => void;
  onClassroom: (id: string) => void;
  onAddClassroom: () => void;
  /** Volta à lista de aulas, mesmo com uma aula aberta. */
  onHome: () => void;
  onHelp: () => void;
  onAccount: () => void;
}

const barButton =
  "inline-flex h-8 items-center gap-1.5 rounded px-2 text-sm whitespace-nowrap pointer-coarse:min-h-11 hover:bg-wood-dark";

export function TopBar(props: Props) {
  const { user, classrooms, classroom, section, onSection, onClassroom, onAddClassroom } = props;
  const addLabel = user.role === "PROFESSOR" ? "Nova turma" : "Entrar em turma";
  const common = [
    ...SECTIONS,
    {
      id: "caderno" as const,
      label: (
        <CountedLabel
          label="Caderno"
          count={props.feedbacks}
          one="nova devolutiva"
          many="novas devolutivas"
        />
      ),
    },
    {
      id: "duvidas" as const,
      label: <CountedLabel label="Dúvidas" count={props.unread} one="nova" many="novas" />,
    },
  ];
  const sections = classroom?.professor.id === user.id ? [...common, OWN] : common;
  const options = (archived: boolean) =>
    classrooms
      .filter(({ archived_at }) => Boolean(archived_at) === archived)
      .map(({ id, title }) => (
        <option key={id} value={id}>
          {title}
        </option>
      ));
  const archived = options(true);
  return (
    <header className="z-10 flex min-h-12 flex-wrap lg:sticky lg:top-0 items-center gap-x-4 lg:max-bar:gap-x-2 border-b-4 border-wood-dark bg-wood px-4 text-chalk on-dark">
      <h1 className="flex h-12 items-center">
        <a
          href="#aulas"
          onClick={props.onHome}
          title="Ir para a página inicial"
          className="inline-flex h-8 items-center rounded pointer-coarse:min-h-11 pointer-coarse:min-w-11 hover:text-chalk-yellow"
        >
          <Brand compact />
        </a>
      </h1>
      <div className="order-1 flex h-12 w-full min-w-0 items-center gap-2 sm:w-auto lg:order-none">
        {classroom && (
          <>
            <select
              aria-label="Turma"
              title={classroom.title}
              value={classroom.id}
              onChange={(event) => onClassroom(event.target.value)}
              className="h-8 max-w-52 lg:max-bar:max-w-28 min-w-0 flex-1 truncate rounded border border-transparent bg-surface px-2 text-sm font-medium text-text"
            >
              {options(false)}
              {archived.length > 0 && <optgroup label="Arquivadas">{archived}</optgroup>}
            </select>
            {!classroom.archived_at && <InviteCode code={classroom.invite_code} />}
          </>
        )}
        <button type="button" title={addLabel} onClick={onAddClassroom} className={`${barButton} relative`}>
          <Plus size={16} aria-hidden="true" />
          <span className="lg:max-xl:sr-only">{addLabel}</span>
        </button>
      </div>
      <div className="order-2 min-w-0 lg:order-none">
        <Tabs inverse label="Seções" options={sections} value={section} onChange={onSection} />
      </div>
      <div className="ml-auto flex h-12 items-center gap-1 lg:order-last">
        <button
          type="button"
          title="Ajuda"
          onClick={props.onHelp}
          className={`${barButton} relative`}
        >
          <CircleHelp size={16} aria-hidden="true" />
          <span className="lg:max-xl:sr-only">Ajuda</span>
        </button>
        <button
          type="button"
          onClick={props.onAccount}
          className={barButton}
          title={`Minha conta: ${user.name}`}
          aria-label="Minha conta"
        >
          <CircleUser size={16} aria-hidden="true" />
          <span>
            <span className="max-sm:hidden lg:max-bar:hidden">Minha conta</span>
            <span className="sm:max-xl:hidden bar:hidden">Conta</span>
          </span>
        </button>
        <button type="button" onClick={() => void signOut()} className={barButton}>
          <LogOut size={16} aria-hidden="true" />
          Sair
        </button>
      </div>
    </header>
  );
}
