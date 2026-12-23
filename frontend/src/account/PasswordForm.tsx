import { type FormEvent, useState } from "react";

import { changePassword } from "../api/account";
import { session } from "../api/session";
import { Button } from "../ui/Button";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

interface Props {
  /** No primeiro acesso, a senha atual é a provisória. */
  currentLabel?: string;
  onChanged: () => void;
}

export function PasswordForm({ currentLabel = "Senha atual", onChanged }: Props) {
  const { pending, error, run } = useAction();
  const [show, setShow] = useState(false);
  const type = show ? "text" : "password";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    void run(async () => {
      session.set(
        await changePassword({
          current_password: String(form.get("current")),
          new_password: String(form.get("new")),
        }),
      );
      element.reset();
      onChanged();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={currentLabel}>
        <input
          name="current"
          type={type}
          required
          maxLength={128}
          autoComplete="current-password"
          className={inputClass}
        />
      </Field>
      <Field label="Nova senha" hint="Pelo menos 8 caracteres.">
        <input
          name="new"
          type={type}
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          className={inputClass}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-accent"
          checked={show}
          onChange={(event) => setShow(event.target.checked)}
        />
        Mostrar o que digitei
      </label>
      <FormError message={error} />
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Salvando…" : "Trocar senha"}
      </Button>
    </form>
  );
}
