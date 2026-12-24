import { type FormEvent, useState } from "react";

import { type Classroom, createClassroom, joinClassroom, type User } from "../api/classrooms";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { Tabs } from "../ui/Tabs";
import { ClassroomFields, readFields } from "./ClassroomFields";

interface Props {
  user: User;
  onClose: () => void;
  onReady: (classroom: Classroom) => void;
}

const MODES = [
  { id: "create", label: "Criar turma" },
  { id: "join", label: "Entrar com código" },
] as const;

export function ClassroomDialog({ user, onClose, onReady }: Props) {
  const isProfessor = user.role === "PROFESSOR";
  const [mode, setMode] = useState<"create" | "join">(isProfessor ? "create" : "join");
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "");
    const fields = readFields(form);
    void run(async () => {
      onReady(mode === "create" ? await createClassroom(fields) : await joinClassroom(code));
    });
  }

  return (
    <Dialog title={isProfessor ? "Nova turma" : "Entrar em uma turma"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {isProfessor && (
          <div className="border-b border-border">
            <Tabs label="Como começar" options={MODES} value={mode} onChange={setMode} />
          </div>
        )}
        {mode === "create" ? (
          <ClassroomFields />
        ) : (
          <Field label="Código de convite" hint="O professor da turma tem este código.">
            <input
              name="code"
              required
              maxLength={12}
              placeholder="EDO-7K2M"
              autoComplete="off"
              className={`${inputClass} num uppercase`}
            />
          </Field>
        )}
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {mode === "create" ? "Criar turma" : "Entrar na turma"}
        </Button>
      </form>
    </Dialog>
  );
}
