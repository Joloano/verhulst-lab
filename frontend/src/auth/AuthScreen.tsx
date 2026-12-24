import { type FormEvent, useState } from "react";

import { REGISTRATION } from "../account/rules";
import { fetchSignupRules, login, register } from "../api/account";
import type { Role } from "../api/classrooms";
import { session } from "../api/session";
import { Button } from "../ui/Button";
import { Field, FormError, inputClass, ShowTyped } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { Tabs } from "../ui/Tabs";
import { AuthLayout } from "./AuthLayout";
import { ForgotPassword } from "./ForgotPassword";

const MODES = [
  { id: "login", label: "Entrar" },
  { id: "register", label: "Criar conta" },
] as const;

const ROLES: readonly { id: Role; label: string; hint: string }[] = [
  { id: "STUDENT", label: "Sou estudante", hint: "Resolvo exercícios e publico soluções." },
  { id: "PROFESSOR", label: "Sou professor", hint: "Crio turmas e publico exercícios." },
];

export function AuthScreen({ notice }: { notice?: string | undefined }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<Role>("STUDENT");
  const [forgot, setForgot] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { pending, error, run } = useAction();

  const rule = REGISTRATION[role];
  const wantsProfessor = mode === "register" && role === "PROFESSOR";
  const signup = useResource(wantsProfessor ? "signup" : null, fetchSignupRules);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    void run(async () => {
      session.set(
        mode === "login"
          ? await login({ login: text("login"), password: text("password") })
          : await register({
              name: text("name"),
              registration: text("registration"),
              email: text("email"),
              password: text("password"),
              role,
              professor_code: text("professor_code"),
            }),
      );
    });
  }

  if (forgot) return <ForgotPassword onBack={() => setForgot(false)} />;

  return (
    <AuthLayout
      title="Equações diferenciais a partir de problemas"
      lead="Parta de uma pergunta, resolva por conta própria e apresente à sua turma."
    >
      {notice && (
        <p role="status" className="mb-4 border-l-4 border-accent bg-surface-muted px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      <div className="mb-4 border-b border-border">
        <Tabs label="Acesso" options={MODES} value={mode} onChange={setMode} />
      </div>
      <form onSubmit={submit} className="space-y-4">
        {mode === "register" && (
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium">Perfil</legend>
            {ROLES.map(({ id, label, hint }) => (
              <label
                key={id}
                className="-mt-px flex items-baseline gap-2 border border-border px-3 py-2 has-checked:bg-surface-muted"
              >
                <input
                  type="radio"
                  name="role"
                  value={id}
                  checked={role === id}
                  onChange={() => setRole(id)}
                  aria-label={label}
                  className="accent-accent"
                />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {mode === "register" && (
          <Field label="Nome">
            <input
              name="name"
              required
              maxLength={120}
              autoComplete="name"
              className={inputClass}
            />
          </Field>
        )}
        {mode === "login" ? (
          <Field label="SIAPE ou matrícula" hint="Também aceita o e-mail da conta.">
            <input
              name="login"
              required
              maxLength={254}
              autoComplete="username"
              autoCapitalize="none"
              className={inputClass}
            />
          </Field>
        ) : (
          <>
            <Field label={rule.label} hint={rule.hint}>
              <input
                key={role}
                name="registration"
                required
                maxLength={20}
                inputMode={rule.numeric ? "numeric" : "text"}
                autoComplete="username"
                className={`${inputClass} num`}
              />
            </Field>
            <Field
              label={role === "PROFESSOR" ? "E-mail" : "E-mail (opcional)"}
              hint={
                role === "PROFESSOR"
                  ? "Para recuperar o acesso, se precisar."
                  : "Para recuperar o acesso e receber avisos da turma."
              }
            >
              <input
                name="email"
                type="email"
                required={role === "PROFESSOR"}
                autoComplete="email"
                className={inputClass}
              />
            </Field>
          </>
        )}
        {signup.data?.professor_code_required && (
          <Field label="Código de professor" hint="A escola entrega este código a quem leciona.">
            <input
              name="professor_code"
              required
              maxLength={128}
              autoComplete="off"
              className={inputClass}
            />
          </Field>
        )}
        <Field
          label="Senha"
          {...(mode === "register" ? { hint: "Pelo menos 8 caracteres." } : {})}
        >
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            required
            minLength={mode === "register" ? 8 : 1}
            maxLength={128}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            className={inputClass}
          />
        </Field>
        <ShowTyped checked={showPassword} onChange={setShowPassword} />
        <FormError message={error} />
        <Button type="submit" variant="primary" size="lg" disabled={pending}>
          {pending ? "Aguarde…" : mode === "login" ? "Entrar" : "Criar conta"}
        </Button>
      </form>
      {mode === "login" && (
        <button
          type="button"
          onClick={() => setForgot(true)}
          className="mt-4 text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover pointer-coarse:min-h-11"
        >
          Esqueci minha senha
        </button>
      )}
    </AuthLayout>
  );
}
