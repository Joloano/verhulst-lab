import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function InviteCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Sem permissão para a área de transferência, o código continua legível e selecionável.
    }
  }

  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`Copiar código da turma ${code}`}
      title="Copiar o código para convidar alunos"
      className="num inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1.5 rounded border border-chalk/60 px-2 text-xs text-chalk hover:bg-wood-dark"
    >
      <span className="select-text">{code}</span>
      <Icon size={13} aria-hidden="true" />
      <span role="status" className="sr-only">
        {copied ? "Código copiado" : ""}
      </span>
    </button>
  );
}
