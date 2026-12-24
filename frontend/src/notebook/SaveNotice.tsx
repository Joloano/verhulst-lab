import type { ReactNode } from "react";

import { Button } from "../ui/Button";
import type { SyncState } from "../sync/useSync";
import { SECTION_LIMIT, SECTION_WARNING, type Work } from "./work";

const count = new Intl.NumberFormat("pt-BR");

export function saveLabel(state: SyncState<Work>, pending: boolean, partial: boolean): string {
  if (state.kind === "retrying") return "Sem conexão";
  if (state.kind !== "idle") return "Não salvo";
  if (partial) return "Salvo em parte";
  return pending ? "Salvando…" : "Salvo";
}

function Notice(props: { children: ReactNode; actions?: ReactNode; tone?: string }) {
  const { children, actions, tone = "border-l-danger" } = props;
  return (
    <div className={`space-y-2 border border-l-4 border-border bg-surface p-3 text-sm ${tone}`}>
      <p>{children}</p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

interface Props {
  state: SyncState<Work>;
  oversized: { id: string; title: string; excess: number }[];
  recovered: boolean;
  busy: boolean;
  /** Falha de uma das saídas oferecidas aqui. */
  error: string | null;
  onRetry: () => void;
  onCopy: () => void;
  onSaveAsNew: () => void;
  onTakeTheirs: () => void;
  onUndoRecovery: () => void;
}

/** O que impede o texto de ser salvo e o que dá para fazer, sem nunca perdê-lo. */
export function SaveNotice(props: Props) {
  const { state, oversized, recovered, busy, error } = props;
  // O que espera uma decisão acompanha a rolagem: no celular, quem escreve não vê o alto da página.
  const needsDecision = state.kind === "conflict" || state.kind === "refused";
  const rescue = (
    <>
      <Button size="sm" disabled={busy} onClick={props.onSaveAsNew}>
        Salvar como novo caderno
      </Button>
      <Button size="sm" disabled={busy} onClick={props.onCopy}>
        Copiar meu texto
      </Button>
    </>
  );
  const failure = error && <strong className="block font-medium text-danger">{error}</strong>;
  return (
    <div
      role="alert"
      className={`space-y-2 empty:hidden ${needsDecision ? "sticky top-0 z-10" : ""}`}
    >
      {state.kind === "conflict" && (
        <Notice
          actions={
            <>
              {rescue}
              <Button size="sm" variant="danger" disabled={busy} onClick={props.onTakeTheirs}>
                Ficar com a versão salva
              </Button>
            </>
          }
        >
          Este caderno foi alterado em outra aba ou aparelho. O seu texto está guardado neste
          navegador, mas não será salvo por cima do outro. {failure}
        </Notice>
      )}
      {state.kind === "refused" && (
        <Notice
          actions={
            <>
              <Button size="sm" onClick={props.onRetry}>
                Tentar de novo
              </Button>
              {rescue}
            </>
          }
        >
          {state.message} O texto está guardado neste navegador. {failure}
        </Notice>
      )}
      {state.kind === "retrying" && (
        <Notice
          actions={
            <Button size="sm" onClick={props.onRetry}>
              Tentar agora
            </Button>
          }
        >
          O servidor não respondeu. O texto está guardado neste navegador e será salvo assim que a
          conexão voltar.
        </Notice>
      )}
      {recovered && (
        <Notice
          tone="border-l-accent"
          actions={
            <Button size="sm" onClick={props.onUndoRecovery}>
              Voltar à versão salva
            </Button>
          }
        >
          Recuperamos mudanças que não tinham chegado ao servidor.
        </Notice>
      )}
      {oversized.map(({ id, title, excess }) => (
        <Notice key={id}>
          <strong>{title}</strong> passou do limite em {count.format(excess)}{" "}
          {excess === 1 ? "caractere" : "caracteres"}. As mudanças desta parte ainda não são salvas:
          reduza-a ou leve um trecho para outra.
        </Notice>
      ))}
    </div>
  );
}

/** Aparece perto do limite de tamanho de uma parte. */
export function SectionCounter({ length }: { length: number }) {
  if (length < SECTION_WARNING) return null;
  const isOver = length > SECTION_LIMIT;
  return (
    <p className={`text-sm ${isOver ? "font-medium text-danger" : "text-muted"}`}>
      {count.format(length)} de {count.format(SECTION_LIMIT)} caracteres
      {isOver && ": reduza para voltar a salvar esta parte"}
    </p>
  );
}
