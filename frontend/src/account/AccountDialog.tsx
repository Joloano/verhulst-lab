import { type FormEvent, useState } from "react";

import { chooseNotices, deleteAccount, fetchEmailRules, updateAccount } from "../api/account";
import type { NoticeKind, User } from "../api/classrooms";
import { session } from "../api/session";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { Tabs } from "../ui/Tabs";
import { notify } from "../ui/toast";
import { PasswordForm } from "./PasswordForm";
import { REGISTRATION } from "./rules";

const SECTIONS = [
  { id: "data", label: "Meus dados" },
  { id: "notices", label: "Avisos" },
  { id: "password", label: "Senha" },
  { id: "delete", label: "Excluir conta" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const NOTICES: readonly { id: NoticeKind; label: string; hint: string }[] = [
  { id: "round", label: "Nova rodada", hint: "Quando o professor abre uma rodada." },
  {
    id: "deadline",
    label: "Prazo perto do fim",
    hint: "Na véspera, se ainda falta entregar algum problema.",
  },
  { id: "reply", label: "Dúvida respondida", hint: "Se você ainda não leu a resposta." },
  { id: "feedback", label: "Devolutiva no caderno", hint: "Se você ainda não abriu o caderno." },
];

interface Props {
  user: User;
  onClose: () => void;
  onUpdated: () => void;
}

const passwordInput = (
  <input
    name="password"
    type="password"
    required
    maxLength={128}
    autoComplete="current-password"
    className={inputClass}
  />
);

function DataForm({ user, onUpdated }: Pick<Props, "user" | "onUpdated">) {
  const { pending, error, run } = useAction();
  const rule = REGISTRATION[user.role];
  const managed = user.created_by_id !== null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    void run(async () => {
      await updateAccount({
        name: text("name"),
        registration: text("registration"),
        email: text("email"),
        current_password: text("password"),
      });
      onUpdated();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {managed && (
        <p className="bg-surface-muted p-3 text-sm">
          Nome e matrícula foram cadastrados pelo professor. Para corrigir, fale com ele.
        </p>
      )}
      <Field label="Nome">
        <input
          name="name"
          required
          maxLength={120}
          readOnly={managed}
          defaultValue={user.name}
          className={inputClass}
        />
      </Field>
      <Field label={rule.label} {...(managed ? {} : { hint: rule.hint })}>
        <input
          name="registration"
          required
          maxLength={20}
          readOnly={managed}
          inputMode={rule.numeric ? "numeric" : "text"}
          defaultValue={user.registration ?? ""}
          className={`${inputClass} num`}
        />
      </Field>
      <Field label={user.role === "PROFESSOR" ? "E-mail" : "E-mail (opcional)"}>
        <input
          name="email"
          type="email"
          required={user.role === "PROFESSOR"}
          defaultValue={user.email ?? ""}
          className={inputClass}
        />
      </Field>
      <Field label="Senha atual" hint="Pedimos a senha para confirmar que é você.">
        {passwordInput}
      </Field>
      <FormError message={error} />
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Salvando…" : "Salvar alterações"}
      </Button>
    </form>
  );
}

function NoticesForm({ user, onUpdated }: Pick<Props, "user" | "onUpdated">) {
  const rules = useResource("email-rules", fetchEmailRules);
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await chooseNotices(NOTICES.map(({ id }) => id).filter((id) => !form.has(id)));
      onUpdated();
    });
  }

  if (rules.error) return <LoadError message={rules.error} onRetry={rules.reload} />;
  if (!rules.data) return <Loading />;
  if (!rules.data.available) {
    return (
      <p className="text-sm">Este sistema não envia e-mails. As novidades aparecem na barra.</p>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      <p>
        {user.email ? (
          <>
            Chegam em <strong className="font-medium">{user.email}</strong>. Dizem o que há de novo,
            sem o conteúdo da mensagem.
          </>
        ) : (
          "Para receber avisos, cadastre um e-mail em Meus dados. Sem ele, tudo funciona do mesmo jeito, e as novidades aparecem na barra."
        )}
      </p>
      <fieldset>
        <legend className="mb-1 font-medium">Quero receber um e-mail sobre</legend>
        {NOTICES.map(({ id, label, hint }) => (
          <label key={id} className="flex items-baseline gap-2 border-t border-border py-2">
            <input
              type="checkbox"
              name={id}
              defaultChecked={!user.muted_notices.includes(id)}
              className="accent-accent"
            />
            <span>
              {label}
              <span className="block text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <FormError message={error} />
      <Button type="submit" variant="primary" disabled={pending}>
        Salvar avisos
      </Button>
    </form>
  );
}

function DeleteForm({ user }: { user: User }) {
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    void run(async () => {
      await deleteAccount(password);
      session.set(null);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      <p>
        {user.role === "PROFESSOR"
          ? "Suas turmas serão excluídas com tudo o que há nelas, menos os cadernos de pesquisa dos alunos, que continuam com eles. Turmas com alunos impedem a exclusão: exclua-as ou remova os alunos antes."
          : "Você sai de todas as turmas. O que a turma já via continua no mural, sem o seu nome. Se ele aparece dentro de uma publicação, exclua-a antes no Mural."}{" "}
        <strong>Não dá para desfazer.</strong>
      </p>
      <p>
        São apagados os <strong>seus cadernos de pesquisa</strong>
        {user.role === "STUDENT" && ", as dúvidas, as respostas das aulas"} e os envios privados.
        Antes, baixe em PDF ou LaTeX o que quiser guardar.
      </p>
      <Field label="Senha atual">{passwordInput}</Field>
      <FormError message={error} />
      <Button type="submit" variant="danger" disabled={pending}>
        {pending ? "Excluindo…" : "Excluir minha conta"}
      </Button>
    </form>
  );
}

export function AccountDialog({ user, onClose, onUpdated }: Props) {
  const [section, setSection] = useState<SectionId>("data");
  // Os avisos são sobre o que o professor faz, e vão só aos alunos.
  const sections = SECTIONS.filter(({ id }) => id !== "notices" || user.role === "STUDENT");
  return (
    <Dialog title="Minha conta" onClose={onClose}>
      <div className="mb-4 border-b border-border">
        <Tabs label="Minha conta" options={sections} value={section} onChange={setSection} />
      </div>
      {section === "data" && (
        <DataForm
          user={user}
          onUpdated={() => {
            notify("Dados atualizados.");
            onUpdated();
          }}
        />
      )}
      {section === "notices" && (
        <NoticesForm
          user={user}
          onUpdated={() => {
            notify("Avisos atualizados.");
            onUpdated();
          }}
        />
      )}
      {section === "password" && (
        <PasswordForm
          onChanged={() => {
            notify("Senha trocada. Outros aparelhos precisarão entrar de novo.");
            onClose();
          }}
        />
      )}
      {section === "delete" && <DeleteForm user={user} />}
    </Dialog>
  );
}
