import { signOut } from "../api/account";
import type { User } from "../api/classrooms";
import { Brand } from "../ui/Brand";
import { Button } from "../ui/Button";
import { PasswordForm } from "./PasswordForm";

/** Quem recebeu senha provisória escolhe a própria antes de usar o sistema. */
export function FirstAccess({ user, onReady }: { user: User; onReady: () => void }) {
  return (
    <main className="mx-3 my-6 max-w-md border border-border bg-surface p-6 sm:mx-auto sm:my-16">
      <p className="mb-6 text-accent">
        <Brand size={24} />
      </p>
      <h1 className="text-xl font-semibold">Olá, {user.name}. Escolha sua senha</h1>
      <p className="mt-1 mb-5 text-sm text-muted">
        A senha que seu professor passou vale só para o primeiro acesso.
      </p>
      <PasswordForm currentLabel="Senha provisória" onChanged={onReady} />
      <div className="mt-6 border-t border-border pt-4">
        <Button onClick={() => void signOut()}>Sair</Button>
      </div>
    </main>
  );
}
