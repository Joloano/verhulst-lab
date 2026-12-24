import { useCallback, useEffect, useState } from "react";

import { fetchNotebook, type Notebook, saveNotebook } from "../api/notebooks";
import { open, type Store, useSync, type Version } from "../sync/useSync";
import { canonical, copyPrefix, restoreWork, withinLimits, type Work, workOf } from "./work";

const versionOf = (notebook: Notebook): Version<Work> => ({
  version: notebook.updated_at,
  work: workOf(notebook),
});

const notebookStore = (userId: string, { id, updated_at }: Notebook): Store<Work> => ({
  prefix: copyPrefix(userId, id),
  load: async () => versionOf(await fetchNotebook(id)),
  // Um caderno existe no servidor desde o começo.
  save: async (work, base) => (await saveNotebook(id, work, base ?? updated_at)).updated_at,
  canonical,
  restore: restoreWork,
  fit: withinLimits,
});

/** Texto do caderno aberto, salvo sozinho no servidor. */
export function useAutosave(userId: string, initial: Notebook) {
  const [store] = useState(() => notebookStore(userId, initial));
  const [opened] = useState(() => open(store, versionOf(initial)));
  const [work, setWork] = useState(opened.work);
  const sync = useSync(
    store,
    opened,
    work,
    "O texto do caderno ficou guardado neste navegador, ainda sem salvar.",
  );
  const { state, pending, recovered, confirmed, flush, adopt } = sync;

  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  const change = useCallback((next: Partial<Work>) => setWork((now) => ({ ...now, ...next })), []);

  /** Volta ao texto que estava no servidor quando o caderno foi aberto. */
  const undoRecovery = useCallback(() => setWork(workOf(initial)), [initial]);

  function show(version: Version<Work>) {
    setWork(version.work);
    adopt(version);
  }

  /** Em um conflito, abandona o texto da tela e fica com o que o servidor tem. */
  const takeTheirs = () => state.kind === "conflict" && show(state.theirs);

  /** O texto da tela já foi para outro lugar: nada deste caderno fica por gravar. */
  const release = () => show(confirmed);

  return { work, state, pending, recovered, change, flush, undoRecovery, takeTheirs, release };
}
