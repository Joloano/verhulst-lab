import { type Round, type RoundDraft, updateRound } from "../api/rounds";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FormError } from "../ui/form";
import { useAction } from "../ui/hooks";
import { fullDate } from "./deadline";

interface Props {
  round: Round;
  /** O que gravar ao encerrar: as mudanças em edição ou a rodada como está. */
  draft: RoundDraft;
  onClose: () => void;
  onClosed: () => void;
}

/** Quem abriu uma solução já a viu, então encerrar uma rodada sempre pede confirmação. */
export function CloseRoundDialog({ round, draft, onClose, onClosed }: Props) {
  const { pending, error, run } = useAction();
  const isEdited = draft !== round;
  return (
    <Dialog title="Encerrar rodada agora" onClose={onClose}>
      <p className="mb-4 text-sm">
        {isEdited && `O prazo escolhido já passou: ${fullDate(draft.deadline)}. `}
        As soluções de {round.title} abrem agora para toda a turma.
      </p>
      <FormError message={error} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              await updateRound(round.id, draft, true);
              onClosed();
            })
          }
        >
          Encerrar e abrir soluções
        </Button>
        <Button onClick={onClose}>{isEdited ? "Corrigir o prazo" : "Cancelar"}</Button>
      </div>
    </Dialog>
  );
}
