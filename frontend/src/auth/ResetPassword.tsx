import { type FormEvent, useState } from "react";

import { confirmPasswordReset, signOut } from "../api/account";
import { Button } from "../ui/Button";
import { Field, FormError, inputClass, ShowTyped } from "../ui/form";
import { useAction } from "../ui/hooks";
import { AuthLayout } from "./AuthLayout";

interface Props {
  token: string;
  onDone: () => void;
  onCancel: () => void;
}

export function ResetPassword({ token, onDone, onCancel }: Props) {
  const { pending, error, run } = useAction();
  const [show, setShow] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("new"));
    void run(async () => {
      await confirmPasswordReset(token, password);
      // Este navegador pode estar com a sessão antiga, já encerrada, ou com a de outra pessoa.
      await signOut();
      onDone();
    });
  }

  return (
    <AuthLayout
      title="Escolha uma nova senha"
      lead="Ao salvar, sua conta sai de todos os aparelhos em que estava aberta."
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nova senha" hint="Pelo menos 8 caracteres.">
          <input
            name="new"
            type={show ? "text" : "password"}
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            className={inputClass}
          />
        </Field>
        <ShowTyped checked={show} onChange={setShow} />
        <FormError message={error} />
        <Button type="submit" variant="primary" size="lg" disabled={pending}>
          {pending ? "Salvando…" : "Salvar nova senha"}
        </Button>
      </form>
      <div className="mt-6">
        <Button onClick={onCancel}>Voltar para entrar</Button>
      </div>
    </AuthLayout>
  );
}
