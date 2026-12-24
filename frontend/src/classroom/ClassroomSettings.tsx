import { Archive, ArchiveRestore, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import {
  type Classroom,
  deleteClassroom,
  rotateInviteCode,
  updateClassroom,
} from "../api/classrooms";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Dialog } from "../ui/Dialog";
import { FormError } from "../ui/form";
import { useAction } from "../ui/hooks";
import { notify } from "../ui/toast";
import { ClassroomFields, readFields } from "./ClassroomFields";

interface Props {
  classroom: Classroom;
  /** Mudou algo que aparece fora daqui, como o nome na barra. */
  onChanged: () => void;
  onDeleted: () => void;
}

/** Dados da turma, visíveis só para o professor dono. */
export function ClassroomSettings({ classroom, onChanged, onDeleted }: Props) {
  const { id, title, description, invite_code, archived_at } = classroom;
  const [dialog, setDialog] = useState<"edit" | "archive" | "delete" | null>(null);
  const { pending, error, run } = useAction();

  function done(message: string) {
    setDialog(null);
    notify(message);
    onChanged();
  }

  async function archive() {
    await updateClassroom(id, { archived: true });
    done("Turma arquivada.");
  }

  return (
    <section aria-label="Dados da turma" className="border border-border bg-surface">
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <div className="min-w-full sm:min-w-0 sm:flex-1">
          <h2 className="text-lg font-semibold break-words">{title}</h2>
          {description && <p className="text-sm break-words whitespace-pre-wrap">{description}</p>}
        </div>
        <Button onClick={() => setDialog("edit")}>
          <Pencil size={16} aria-hidden="true" />
          Editar nome e descrição
        </Button>
        {archived_at ? (
          <Button
            variant="primary"
            disabled={pending}
            onClick={() =>
              void run(async () => {
                await updateClassroom(id, { archived: false });
                done("Turma reaberta.");
              })
            }
          >
            <ArchiveRestore size={16} aria-hidden="true" />
            Reabrir turma
          </Button>
        ) : (
          <Button onClick={() => setDialog("archive")}>
            <Archive size={16} aria-hidden="true" />
            Arquivar
          </Button>
        )}
        <Button onClick={() => setDialog("delete")}>
          <Trash2 size={16} aria-hidden="true" />
          Excluir turma
        </Button>
      </div>
      {!archived_at && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-3 text-sm">
          <p className="min-w-full sm:min-w-0 sm:flex-1">
            Código de convite: <strong className="num">{invite_code}</strong>
            <span className="block text-muted">
              Ao trocar, o código antigo deixa de funcionar. Quem já entrou continua na turma.
            </span>
          </p>
          <Button
            disabled={pending}
            onClick={() =>
              void run(async () => {
                const { invite_code: code } = await rotateInviteCode(id);
                done(`O novo código é ${code}. O antigo não funciona mais.`);
              })
            }
          >
            <RefreshCw size={16} aria-hidden="true" />
            Trocar código
          </Button>
        </div>
      )}
      {error && (
        <div className="px-4 pb-3">
          <FormError message={error} />
        </div>
      )}

      {dialog === "edit" && (
        <EditDialog
          classroom={classroom}
          onClose={() => setDialog(null)}
          onSaved={() => done("Dados da turma atualizados.")}
        />
      )}
      {dialog === "archive" && (
        <ConfirmDialog
          title="Arquivar turma"
          action="Arquivar turma"
          onClose={() => setDialog(null)}
          onConfirm={archive}
        >
          <p>
            <strong className="font-medium">{title}</strong> sai da lista principal e fica só para
            leitura: ninguém publica, entrega, comenta nem envia dúvidas, e o código de convite para
            de funcionar.
          </p>
          <p>Você e os alunos continuam consultando tudo, e dá para reabrir quando quiser.</p>
        </ConfirmDialog>
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title="Excluir turma"
          action="Excluir turma"
          {...(archived_at
            ? {}
            : { alternative: <Button onClick={() => setDialog("archive")}>Só arquivar</Button> })}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteClassroom(id);
            notify("Turma excluída.");
            onDeleted();
          }}
        >
          <p>
            Tudo o que há em <strong className="font-medium">{title}</strong> é apagado para todos:
            exercícios, rodadas, soluções, arquivos, comentários, gráficos, dúvidas e respostas das
            aulas. <strong className="font-medium">Não dá para desfazer.</strong>
          </p>
          <p>
            Os cadernos de pesquisa continuam com quem os escreveu. As contas que você cadastrou e
            que ficarem sem nada também são excluídas.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function EditDialog(props: { classroom: Classroom; onClose: () => void; onSaved: () => void }) {
  const { classroom, onClose, onSaved } = props;
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readFields(event.currentTarget);
    void run(async () => {
      await updateClassroom(classroom.id, fields);
      onSaved();
    });
  }

  return (
    <Dialog title="Editar turma" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <ClassroomFields classroom={classroom} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          Salvar alterações
        </Button>
      </form>
    </Dialog>
  );
}
