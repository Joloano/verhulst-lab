import { type FormEvent, useState } from "react";

import { fetchResetRules, requestPasswordReset } from "../api/account";
import { Button } from "../ui/Button";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { AuthLayout } from "./AuthLayout";

/** Vale para todos: dizer quem tem ou não e-mail revelaria quais contas existem. */
function WithoutEmail() {
  return (
    <section className="mt-6 border-t border-border pt-4 text-sm">
      <h2 className="font-semibold">Sua conta não tem e-mail?</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Se o professor cadastrou você, peça a ele uma nova senha provisória.</li>
        <li>Se você criou a conta, procure quem administra o sistema na sua escola.</li>
      </ul>
    </section>
  );
}

export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const rules = useResource("reset", fetchResetRules);
  const { pending, error, run } = useAction();
  const [sent, setSent] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const login = String(new FormData(event.currentTarget).get("login"));
    void run(async () => {
      await requestPasswordReset(login);
      setSent(true);
    });
  }

  return (
    <AuthLayout
      title={sent ? "Confira seu e-mail" : "Esqueci minha senha"}
      lead={
        sent
          ? "Se a conta existir e tiver e-mail, o link chega em alguns minutos."
          : "Você escolhe outra senha por um link enviado ao e-mail da conta."
      }
    >
      {rules.loading && <Loading />}
      {rules.error && <LoadError message={rules.error} onRetry={rules.reload} />}
      {rules.data?.available === false && (
        <p className="text-sm">O envio de e-mail não está ativado neste sistema.</p>
      )}
      {sent && (
        <p role="status" className="text-sm">
          O link vale por pouco tempo e funciona uma única vez. Não chegou? Veja a caixa de spam.
        </p>
      )}
      {rules.data?.available && !sent && (
        <form onSubmit={submit} className="space-y-4">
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
          <FormError message={error} />
          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Enviando…" : "Enviar link"}
          </Button>
        </form>
      )}
      <WithoutEmail />
      <div className="mt-6">
        <Button onClick={onBack}>Voltar para entrar</Button>
      </div>
    </AuthLayout>
  );
}
