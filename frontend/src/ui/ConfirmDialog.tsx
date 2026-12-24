import type { ReactNode } from "react";

import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FormError } from "./form";
import { useAction } from "./hooks";

interface Props {
  title: string;
  /** Texto do botão que confirma: diz o que ele faz. */
  action: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** O que acontece com o conteúdo e com quem o via. */
  children: ReactNode;
  /** Outra saída, além de confirmar e cancelar. */
  alternative?: ReactNode;
}

/** Pede confirmação antes do que não dá para desfazer. */
export function ConfirmDialog(props: Props) {
  const { title, action, onConfirm, onClose, children, alternative } = props;
  const { pending, error, run } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="mb-4 space-y-2 text-sm">{children}</div>
      <FormError message={error} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="danger" disabled={pending} onClick={() => void run(onConfirm)}>
          {action}
        </Button>
        {alternative}
        <Button onClick={onClose}>Cancelar</Button>
      </div>
    </Dialog>
  );
}
