import { type FormEvent, useState } from "react";

import { REGISTRATION } from "../account/rules";
import { fetchSignupRules, login, register } from "../api/account";
import type { Role } from "../api/classrooms";
import { session } from "../api/session";
import { Button } from "../ui/Button";
import { Brand } from "../ui/Brand";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { Tabs } from "../ui/Tabs";
import { LogisticFigure } from "./LogisticFigure";

const MODES = [
  { id: "login", label: "Entrar" },
  { id: "register", label: "Criar conta" },
] as const;

const ROLES: readonly { id: Role; label: string; hint: string }[] = [
  { id: "STUDENT", label: "Sou estudante", hint: "Resolvo exercícios e publico soluções." },
  { id: "PROFESSOR", label: "Sou professor", hint: "Crio turmas e publico exercícios." },
];

export function AuthScreen() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<Role>("STUDENT");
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

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[28rem_1fr]">
      <main className="bg-surface px-6 py-8 sm:px-10 lg:min-h-screen lg:border-r-[6px] lg:border-wood">
        <p className="mb-10 text-accent">
          <Brand size={24} />
        </p>
        <h1 className="text-2xl leading-tight font-semibold text-balance">
          Equações diferenciais a partir de problemas
        </h1>
        <p className="mt-2 mb-6 text-sm text-muted">
          Preveja, teste e construa a equação logística com a sua turma.
        </p>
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
              <Field label={role === "PROFESSOR" ? "E-mail" : "E-mail (opcional)"}>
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
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={mode === "register" ? 8 : 1}
              maxLength={128}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              className={inputClass}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-accent"
              aria-controls="password"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
            />
            Mostrar o que digitei
          </label>
          <FormError message={error} />
          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Aguarde…" : mode === "login" ? "Entrar" : "Criar conta"}
          </Button>
        </form>
      </main>
      <aside className="hidden items-center p-12 lg:flex">
        <LogisticFigure />
      </aside>
    </div>
  );
}
