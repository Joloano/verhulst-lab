import { Fragment, type ReactNode, useEffect, useState } from "react";

import { useReadOnly } from "../classroom/readOnly";
import { formatDate } from "../mural/format";
import { type Opened, type Store, type SyncState, unsaved, useSync } from "../sync/useSync";
import { Button } from "../ui/Button";
import { useResource } from "../ui/hooks";
import { Loading } from "../ui/LoadState";
import { type DraftPlace, draftStore, openDraft } from "./draft";

export interface OpenDraft<W> {
  /** `null` quando nada é guardado: fora de uma turma ou em uma arquivada. */
  store: Store<W> | null;
  opened: Opened<W>;
  start: W;
  /** Abre de novo, com o que está no servidor. */
  reopen: () => void;
}

interface Props<W> {
  place: DraftPlace | null;
  /** O trabalho sem nenhuma mudança. */
  start: W;
  restore: (value: unknown) => W | null;
  children: (draft: OpenDraft<W>) => ReactNode;
}

/** Busca o rascunho antes de abrir a tela, que assim já nasce com o conteúdo dele. */
export function DraftGate<W>({ place, start: initial, restore, children }: Props<W>) {
  const readOnly = useReadOnly();
  const [start] = useState(initial);
  const [store] = useState(() => place && draftStore(place, start, restore));
  const [round, setRound] = useState(0);
  const { data } = useResource(store && `${store.prefix}${round}`, async () =>
    store ? openDraft(store, start) : unsaved(start),
  );
  if (store && !data) return <Loading label="Abrindo o Estúdio…" />;
  const work = data?.work ?? start;
  const draft: OpenDraft<W> =
    store && data && !readOnly
      ? { store, opened: data, start, reopen: () => setRound(round + 1) }
      : { store: null, opened: unsaved(work), start, reopen: () => undefined };
  return <Fragment key={round}>{children(draft)}</Fragment>;
}

export interface Draft {
  state: SyncState<unknown>;
  pending: boolean;
  /** Quando o servidor o guardou; `null` se não há rascunho lá. */
  version: string | null;
  /** O trabalho foi publicado: o rascunho deixa de existir. */
  finish: () => void;
  /** Em um conflito, troca o que está na tela pelo que veio de outro aparelho. */
  openTheirs: () => void;
  /** Em um conflito, fica com o que está na tela. */
  overwrite: () => void;
}

/** Guarda o trabalho da tela como rascunho, no servidor e, até chegar lá, neste navegador. */
export function useDraft<W>({ store, opened, start, reopen }: OpenDraft<W>, work: W): Draft {
  const sync = useSync(
    store,
    opened,
    work,
    "O rascunho ficou guardado neste navegador e será enviado quando você voltar.",
  );
  const { state, pending, confirmed, flush, abandon, overwrite, finish } = sync;

  useEffect(() => {
    // Ao fechar a página ou trocar de aplicativo no celular, não dá para esperar.
    const hide = () => document.visibilityState === "hidden" && void flush();
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [flush]);

  return {
    state,
    pending,
    version: confirmed.version,
    overwrite,
    finish: () => finish(start),
    openTheirs: () => {
      if (state.kind === "conflict") abandon(state.theirs);
      reopen();
    },
  };
}

/** Diz, ao lado do título, se já dá para continuar em outro aparelho. */
export function DraftLabel({ draft }: { draft: Draft }) {
  const { state, pending, version } = draft;
  const label =
    state.kind === "retrying"
      ? "Sem conexão: guardado neste navegador"
      : state.kind !== "idle"
        ? "Rascunho não salvo"
        : pending
          ? "Salvando rascunho…"
          : version && "Rascunho salvo";
  return (
    <span role="status" className="text-sm text-muted empty:hidden">
      {label}
    </span>
  );
}

/** O que impede o rascunho de ser salvo, com o que dá para fazer. */
export function DraftNotice({ draft }: { draft: Draft }) {
  const { state, overwrite, openTheirs } = draft;
  if (state.kind !== "conflict" && state.kind !== "refused") return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 border border-l-4 border-border border-l-danger bg-surface px-3 py-2 text-sm"
    >
      {state.kind === "refused" ? (
        `${state.message} O rascunho está guardado neste navegador.`
      ) : (
        <>
          <span className="min-w-full sm:min-w-0">
            Este trabalho mudou em outra aba ou aparelho
            {state.theirs.version && `, em ${formatDate(state.theirs.version)}`}. Escolha com qual
            ficar: a outra versão será apagada.
          </span>
          <Button size="sm" onClick={openTheirs}>
            Abrir a versão de lá
          </Button>
          <Button size="sm" onClick={overwrite}>
            Ficar com esta
          </Button>
        </>
      )}
    </div>
  );
}
