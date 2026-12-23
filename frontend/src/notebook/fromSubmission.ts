import type { Submission } from "../api/classrooms";
import { EQUATIONS, restoreField } from "../field/snapshot";

/** Texto inicial a partir de uma solução publicada; o acadêmico o reescreve para o leitor. */
export function draftFromSubmission(submission: Submission): string {
  const field = restoreField(submission.params_json);
  const equation = submission.equation_latex ?? (field ? EQUATIONS[field.model] : null);
  return [
    `### ${submission.title.replace(/[\\`*_[\]<>#$]/g, "\\$&")}`,
    equation && `$$\n${equation}\n$$`,
    submission.theory_md,
    submission.steps_md,
  ]
    .filter(Boolean)
    .join("\n\n");
}
