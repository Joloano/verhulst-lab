import type { LabSnapshot } from "../lab/snapshot";
import { restoreSnapshot } from "../lab/snapshot";

export interface Draft {
  title: string;
  statement: string;
  steps: string;
  snapshot: LabSnapshot;
}

/** Lê um rascunho deste navegador; conteúdo inválido é tratado como inexistente. */
export function loadDraft(key: string | null): Draft | null {
  if (key === null) return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof value !== "object" || value === null) return null;
    const { title, statement, steps, snapshot } = value as Record<string, unknown>;
    if (typeof title !== "string" || typeof statement !== "string") return null;
    if (typeof steps !== "string" || typeof snapshot !== "object" || !snapshot) return null;
    const latex = "latex" in snapshot && typeof snapshot.latex === "string" ? snapshot.latex : "";
    return { title, statement, steps, snapshot: restoreSnapshot(latex, snapshot) };
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: Draft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Armazenamento cheio ou bloqueado: a resolução segue na tela, só não é recuperável.
  }
}

export const clearDraft = (key: string): void => localStorage.removeItem(key);
