import { CircleHelp, CircleUser, LogOut, Plus } from "lucide-react";

import { signOut } from "../api/account";
import { Dialog } from "../ui/Dialog";
import { InviteCode } from "./InviteCode";

interface Props {
  /** `null` sem turma ou em uma turma arquivada. */
  code: string | null;
  addLabel: string;
  onAddClassroom: () => void;
  onAccount: () => void;
  onHelp: () => void;
  onClose: () => void;
}

/** No celular e no tablet, o que não cabe na barra, com o nome por extenso. */
export function MoreDialog(props: Props) {
  const { code, addLabel, onClose } = props;
  const options = [
    { icon: Plus, label: addLabel, open: props.onAddClassroom },
    { icon: CircleUser, label: "Minha conta", open: props.onAccount },
    { icon: CircleHelp, label: "Ajuda", open: props.onHelp },
    { icon: LogOut, label: "Sair", open: () => void signOut() },
  ];
  return (
    <Dialog title="Mais opções" onClose={onClose}>
      {code && (
        <div className="mb-2 flex items-center justify-between gap-3 border-b border-border px-2 pb-3 text-sm">
          Código da turma
          <InviteCode code={code} onSheet />
        </div>
      )}
      <ul>
        {options.map(({ icon: Icon, label, open }) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => {
                onClose();
                open();
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded px-2 text-left hover:bg-surface-muted"
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
