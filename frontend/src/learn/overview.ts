import type { Overview, StudentResponse } from "../api/lessons";
import type { Lesson, Step } from "./types";

export interface StepSummary {
  step: Step;
  responses: StudentResponse[];
  finished: number;
  solved: number;
  firstTry: number;
  withHints: number;
  /** Erros mais frequentes, do mais comum ao menos comum. */
  wrong: { label: string; students: number }[];
  /** Metade ou mais de quem tentou não acertou de primeira. */
  worthDiscussing: boolean;
}

const hasRightAnswer = (step: Step) => !["sketch", "compare", "open"].includes(step.kind);

export function summarizeStep(overview: Overview, lesson: Lesson, step: Step): StepSummary {
  const responses = overview.responses.filter(
    (r) => r.lesson === lesson.number && r.step === step.id,
  );
  const count = (test: (r: StudentResponse) => boolean) => responses.filter(test).length;
  const wrong = new Map<string, number>();
  for (const response of responses) {
    // Um aluno que repete o mesmo erro conta uma vez: interessa quantos pensam assim.
    for (const label of new Set(response.wrong_answers))
      wrong.set(label, (wrong.get(label) ?? 0) + 1);
  }
  const firstTry = count((r) => r.first_try);
  const tried = count((r) => r.attempts > 0);
  return {
    step,
    responses,
    finished: count((r) => r.finished),
    solved: count((r) => r.solved),
    firstTry,
    withHints: count((r) => r.hints_used > 0),
    wrong: [...wrong]
      .map(([label, students]) => ({ label, students }))
      .sort((a, b) => b.students - a.students),
    worthDiscussing: hasRightAnswer(step) && tried >= 2 && firstTry * 2 <= tried,
  };
}

export function finishedSteps(overview: Overview, lesson: Lesson, userId: string): number {
  const ids = new Set(lesson.steps.map((step) => step.id));
  return overview.responses.filter(
    (r) => r.user_id === userId && r.lesson === lesson.number && r.finished && ids.has(r.step),
  ).length;
}
