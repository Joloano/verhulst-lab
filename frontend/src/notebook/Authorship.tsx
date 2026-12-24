import { ArrowUp, Plus, Trash2 } from "lucide-react";

import type { Notebook, NotebookContent, Person } from "../api/notebooks";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/form";
import { authorsOf, bylineOf, bylineText } from "./authorship";

/** Limites do servidor. */
const MAX_AUTHORS = 12;
const MAX_ADVISORS = 3;

interface Props {
  notebook: Notebook;
  /** Nulo para quem só lê. */
  onChange: ((next: Partial<NotebookContent>) => void) | null;
  anonymous: boolean;
  onAnonymous: (anonymous: boolean) => void;
}

/** Quem assina o trabalho. Tudo é opcional: sem nada aqui, sai o nome da conta. */
export function Authorship({ notebook, onChange, anonymous, onAnonymous }: Props) {
  if (!onChange) {
    return (
      <>
        <h2 className="text-lg font-semibold">Autoria</h2>
        <ul className="text-sm">
          {bylineText(bylineOf(notebook)).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <>
      <h2 className="text-lg font-semibold">Autoria</h2>
      <p className="text-sm text-muted">
        Quem assina o trabalho, na ordem em que os nomes devem aparecer. Só o nome é preciso; a
        instituição e o e-mail, se houver, saem abaixo dele no PDF e no LaTeX.
      </p>
      <People
        title="Autores"
        who="autor"
        people={authorsOf(notebook)}
        max={MAX_AUTHORS}
        // O trabalho tem sempre quem o assine.
        min={1}
        onChange={(authors) => onChange({ authors })}
      />
      <People
        title="Orientação"
        who="orientador"
        people={notebook.content.advisors}
        max={MAX_ADVISORS}
        min={0}
        onChange={(advisors) => onChange({ advisors })}
      />
      <label className="flex items-baseline gap-2 border-t border-border pt-3 text-sm">
        <input
          type="checkbox"
          className="accent-accent"
          checked={anonymous}
          onChange={(event) => onAnonymous(event.target.checked)}
        />
        <span>
          Baixar sem identificação
          <span className="block text-muted">
            Para eventos e revistas que avaliam sem saber quem escreveu. Confira se o texto também
            não cita os autores. Vale até você fechar o caderno.
          </span>
        </span>
      </label>
    </>
  );
}

interface PeopleProps {
  title: string;
  who: string;
  people: Person[];
  max: number;
  min: number;
  onChange: (people: Person[]) => void;
}

function People({ title, who, people, max, min, onChange }: PeopleProps) {
  const set = (index: number, change: Partial<Person>) =>
    onChange(people.map((person, i) => (i === index ? { ...person, ...change } : person)));
  const raise = (index: number) => {
    const next = [...people];
    next.splice(index - 1, 0, ...next.splice(index, 1));
    onChange(next);
  };
  // Quem trabalha junto costuma ser do mesmo lugar.
  const add = () =>
    onChange([...people, { name: "", institution: people.at(-1)?.institution ?? "", email: "" }]);

  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <ol>
        {people.map((person, i) => (
          <li
            key={i}
            className="grid gap-2 border-t border-border py-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
          >
            {(
              [
                ["name", "Nome", 120],
                ["institution", "Instituição", 200],
                ["email", "E-mail", 254],
              ] as const
            ).map(([field, label, maxLength]) => (
              <input
                key={field}
                aria-label={`${label} do ${who} ${i + 1}`}
                placeholder={field === "name" ? label : `${label} (opcional)`}
                inputMode={field === "email" ? "email" : "text"}
                maxLength={maxLength}
                value={person[field]}
                onChange={(event) => set(i, { [field]: event.target.value })}
                className={inputClass}
              />
            ))}
            <div className="flex gap-2 sm:w-[5.5rem] sm:justify-end">
              {i > 0 && (
                <Button size="sm" aria-label={`Subir o ${who} ${i + 1}`} onClick={() => raise(i)}>
                  <ArrowUp size={14} aria-hidden="true" />
                </Button>
              )}
              {people.length > min && (
                <Button
                  size="sm"
                  aria-label={`Tirar o ${who} ${i + 1}`}
                  onClick={() => onChange(people.filter((_, j) => j !== i))}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {people.length < max && (
        <Button size="sm" onClick={add}>
          <Plus size={14} aria-hidden="true" />
          Acrescentar {who}
        </Button>
      )}
    </section>
  );
}
