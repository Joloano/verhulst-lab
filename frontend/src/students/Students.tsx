import { KeyRound, Pencil, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";

import { listStudents, type Student } from "../api/account";
import type { Classroom } from "../api/classrooms";
import { useReadOnly } from "../classroom/readOnly";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/form";
import { useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import {
  type Credentials,
  CredentialsDialog,
  RemoveStudentDialog,
  ResetPasswordDialog,
  StudentFormDialog,
} from "./StudentDialogs";

type OpenDialog =
  | { type: "form"; student?: Student }
  | { type: "reset" | "remove"; student: Student }
  | { type: "credentials"; credentials: Credentials }
  | null;

const simplify = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function situation(student: Student): string {
  if (!student.managed) return "Conta criada pelo aluno";
  return student.must_change_password ? "Aguardando primeiro acesso" : "Ativo";
}

/** Cadastro de alunos da turma, visível só para o professor dono. */
export function Students({ classroom }: { classroom: Classroom }) {
  const { data, error, loading, reload } = useResource(`students:${classroom.id}`, () =>
    listStudents(classroom.id),
  );
  const readOnly = useReadOnly();
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const close = () => setDialog(null);

  const term = simplify(search.trim());
  const students = (data ?? []).filter((student) =>
    simplify(`${student.name} ${student.registration ?? ""} ${student.email ?? ""}`).includes(term),
  );

  return (
    <section aria-label="Alunos" className="border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <h2 className="text-lg font-semibold">Alunos</h2>
        <input
          type="search"
          aria-label="Buscar aluno"
          placeholder="Nome, matrícula ou e-mail"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={`${inputClass} order-last min-w-0 basis-full sm:order-none sm:max-w-72 sm:flex-1 sm:basis-auto`}
        />
        {data && (
          <span role="status" className="num text-sm text-muted">
            {students.length} de {data.length}
          </span>
        )}
        {!readOnly && (
          <Button variant="primary" className="ml-auto" onClick={() => setDialog({ type: "form" })}>
            <UserPlus size={16} aria-hidden="true" />
            Novo aluno
          </Button>
        )}
      </div>

      {loading && <Loading label="Carregando alunos…" />}
      {error && <LoadError message={error} onRetry={reload} />}
      {data?.length === 0 && (
        <p className="p-4 text-sm">
          {readOnly ? (
            "Nenhum aluno nesta turma."
          ) : (
            <>
              Nenhum aluno ainda. Cadastre um aqui ou envie o código{" "}
              <strong className="num">{classroom.invite_code}</strong> para eles entrarem sozinhos.
            </>
          )}
        </p>
      )}
      {data && data.length > 0 && students.length === 0 && (
        <p className="p-4 text-sm">Nenhum aluno encontrado para “{search.trim()}”.</p>
      )}

      <ul aria-label="Alunos da turma">
        {students.map((student) => (
          <li
            key={student.id}
            className="grid items-center gap-x-6 gap-y-2 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto]"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{student.name}</p>
              <p className="truncate text-sm text-muted">{student.email ?? "Sem e-mail"}</p>
            </div>
            <div className="min-w-0 text-sm">
              <p>
                <span className="text-muted">Matrícula </span>
                <span className="num font-medium">{student.registration ?? "não informada"}</span>
              </p>
              <p className="text-muted">{situation(student)}</p>
            </div>
            <div className="flex flex-wrap gap-2 md:justify-end">
              {student.managed && (
                <>
                  <Button
                    aria-label={`Editar ${student.name}`}
                    onClick={() => setDialog({ type: "form", student })}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    Editar
                  </Button>
                  <Button
                    aria-label={`Nova senha para ${student.name}`}
                    onClick={() => setDialog({ type: "reset", student })}
                  >
                    <KeyRound size={16} aria-hidden="true" />
                    Nova senha
                  </Button>
                </>
              )}
              <Button
                variant="danger"
                aria-label={`Remover ${student.name}`}
                onClick={() => setDialog({ type: "remove", student })}
              >
                <UserMinus size={16} aria-hidden="true" />
                Remover
              </Button>
            </div>
          </li>
        ))}
      </ul>

      {dialog?.type === "form" && (
        <StudentFormDialog
          classroomId={classroom.id}
          student={dialog.student}
          onClose={close}
          onCreated={(credentials) => {
            setDialog({ type: "credentials", credentials });
            reload();
          }}
          onUpdated={() => {
            close();
            notify("Dados do aluno atualizados.");
            reload();
          }}
        />
      )}
      {dialog?.type === "credentials" && (
        <CredentialsDialog credentials={dialog.credentials} onClose={close} />
      )}
      {dialog?.type === "reset" && (
        <ResetPasswordDialog
          classroomId={classroom.id}
          student={dialog.student}
          onClose={close}
          onReset={(credentials) => {
            setDialog({ type: "credentials", credentials });
            reload();
          }}
        />
      )}
      {dialog?.type === "remove" && (
        <RemoveStudentDialog
          classroomId={classroom.id}
          student={dialog.student}
          onClose={close}
          onRemoved={(accountDeleted) => {
            close();
            notify(accountDeleted ? "Aluno e conta removidos." : "Aluno removido da turma.");
            reload();
          }}
        />
      )}
    </section>
  );
}
