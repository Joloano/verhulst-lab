import { Check, Copy } from "lucide-react";
import { type FormEvent, useState } from "react";

import {
  createStudent,
  removeStudent,
  resetStudentPassword,
  type Student,
  updateStudent,
} from "../api/account";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

export interface Credentials {
  student: Student;
  password: string;
}

interface FormProps {
  classroomId: string;
  student?: Student | undefined;
  onClose: () => void;
  onCreated: (credentials: Credentials) => void;
  onUpdated: () => void;
}

export function StudentFormDialog(props: FormProps) {
  const { classroomId, student, onClose, onCreated, onUpdated } = props;
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const data = { name: text("name"), registration: text("registration"), email: text("email") };
    void run(async () => {
      if (student) {
        await updateStudent(classroomId, student.id, data);
        onUpdated();
      } else {
        const created = await createStudent(classroomId, data);
        onCreated({ student: created.student, password: created.temporary_password });
      }
    });
  }

  return (
    <Dialog title={student ? "Editar aluno" : "Novo aluno"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome">
          <input
            name="name"
            required
            maxLength={120}
            defaultValue={student?.name}
            className={inputClass}
          />
        </Field>
        <Field label="Matrícula" hint="É o usuário com que o aluno entra.">
          <input
            name="registration"
            required
            maxLength={20}
            autoComplete="off"
            defaultValue={student?.registration ?? ""}
            className={`${inputClass} num`}
          />
        </Field>
        <Field label="E-mail (opcional)">
          <input
            name="email"
            type="email"
            autoComplete="off"
            defaultValue={student?.email ?? ""}
            className={inputClass}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Salvando…" : student ? "Salvar alterações" : "Cadastrar aluno"}
        </Button>
      </form>
    </Dialog>
  );
}

export function CredentialsDialog({
  credentials: { student, password },
  onClose,
}: {
  credentials: Credentials;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `Verhulst Lab\nUsuário: ${student.registration}\nSenha provisória: ${password}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Sem acesso à área de transferência, os dados seguem visíveis para copiar à mão.
    }
  }

  const Icon = copied ? Check : Copy;
  return (
    <Dialog title={`Acesso de ${student.name}`} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 bg-surface-muted p-4">
        <dt className="text-sm text-muted">Usuário</dt>
        <dd className="num font-medium select-all">{student.registration}</dd>
        <dt className="text-sm text-muted">Senha provisória</dt>
        <dd className="num font-medium select-all">{password}</dd>
      </dl>
      <p className="my-4 text-sm">
        Copie agora: <strong>esta senha não será mostrada de novo.</strong> No primeiro acesso, o
        aluno escolhe a própria.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => void copy()}>
          <Icon size={16} aria-hidden="true" />
          {copied ? "Copiado" : "Copiar usuário e senha"}
        </Button>
        <Button onClick={onClose}>Concluir</Button>
      </div>
    </Dialog>
  );
}

interface ConfirmProps {
  classroomId: string;
  student: Student;
  onClose: () => void;
}

export function ResetPasswordDialog({
  classroomId,
  student,
  onClose,
  onReset,
}: ConfirmProps & { onReset: (credentials: Credentials) => void }) {
  const { pending, error, run } = useAction();
  return (
    <Dialog title="Gerar nova senha" onClose={onClose}>
      <p className="mb-4 text-sm">
        A senha atual de {student.name} deixa de valer e o acesso é encerrado em todos os aparelhos.
      </p>
      <FormError message={error} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              const { temporary_password } = await resetStudentPassword(classroomId, student.id);
              onReset({ student, password: temporary_password });
            })
          }
        >
          Gerar nova senha
        </Button>
        <Button onClick={onClose}>Cancelar</Button>
      </div>
    </Dialog>
  );
}

export function RemoveStudentDialog({
  classroomId,
  student,
  onClose,
  onRemoved,
}: ConfirmProps & { onRemoved: (accountDeleted: boolean) => void }) {
  const { pending, error, run } = useAction();
  return (
    <Dialog title="Remover da turma" onClose={onClose}>
      <p className="mb-4 text-sm">
        {student.name} perde o acesso à turma. O que já publicou continua no mural, e os cadernos de
        pesquisa continuam com quem os escreveu.
        {student.managed &&
          " Se não publicou nada, não tem caderno nem está em outra turma, a conta também é excluída, sem volta."}
      </p>
      <FormError message={error} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="danger"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              onRemoved((await removeStudent(classroomId, student.id)).account_deleted);
            })
          }
        >
          Remover aluno
        </Button>
        <Button onClick={onClose}>Cancelar</Button>
      </div>
    </Dialog>
  );
}
