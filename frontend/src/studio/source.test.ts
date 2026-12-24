import { beforeEach, expect, it, vi } from "vitest";

import type { Exercise, Submission } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { HEAT } from "../field/snapshot";
import { loadWork, localSeed, parseStudioPath, studioPath, type StudioSource } from "./source";

const author = { id: "a", name: "Ana", role: "STUDENT" as const };
const exercise: Exercise = {
  type: "EXERCISE", id: "e", classroom_id: "c", author, title: "Fóssil", statement_md: "Quando?",
  canonical_latex: "N'=-kN", default_params: { values: { k: 0.12 } }, model_hidden: false, attachments: [],
  round: { id: "r", title: "Rodada 1", deadline: "2099-01-01T00:00:00Z", is_open: true },
  created_at: "2026-12-23T12:00:00Z",
};
const submission: Submission = {
  type: "SUBMISSION", id: "s", classroom_id: "c", exercise_id: "e", author, kind: "INTERACTIVE",
  title: "Minha solução", steps_md: "Separei.", theory_md: "", equation_latex: "N'=-2N",
  params_json: { y0: 7 }, visibility: "CLASS_FEED", sealed_until: null, locked: false, edited_at: null, attachments: [],
  comment_count: 0, created_at: "2026-12-23T12:00:00Z",
};
const graph = {
  id: "g", classroom_id: "c", exercise_id: "e", title: "Pista", confirmed_latex: "N'=-3N",
  params_json: { values: { r: 0.9 }, y0: 3 }, view_config_json: { view: "phase" },
} as unknown as SavedGraph;

const answers: Record<string, unknown> = {};
beforeEach(() => {
  Object.assign(answers, { "/exercises/e": exercise, "/submissions/s": submission, "/graphs/g": graph });
  vi.stubGlobal("fetch", async (input: string) => {
    const path = input.replace("/api/v1", "");
    return path in answers
      ? Response.json(answers[path])
      : Response.json({ detail: "Exercício não encontrado." }, { status: 404 });
  });
});

it("vai e volta entre o endereço e o que está aberto", () => {
  const sources: StudioSource[] = [
    { kind: "livre" }, { kind: "calor" }, { kind: "corda" },
    { kind: "exercicio", id: "3f2b-11" }, { kind: "solucao", id: "s" }, { kind: "grafico", id: "g" },
  ];
  for (const source of sources) expect(parseStudioPath(studioPath(source))).toEqual(source);
  // Um endereço montado por terceiros não escolhe outro caminho do servidor.
  for (const path of ["exercicio", "exercicio/", "exercicio/..", "exercicio/a/b", "solucao/x?y=1", "outro/s"]) {
    expect(parseStudioPath(path)).toEqual({ kind: "livre" });
  }
});

it("solução e gráfico trazem o enunciado e a rodada do exercício", async () => {
  const work = await loadWork({ kind: "solucao", id: "s" });
  expect(work.classroomId).toBe("c");
  expect(work.seed).toMatchObject({ title: "Minha solução", steps: "Separei.", exercise, snapshot: { latex: "N'=-2N", y0: 7 } });
  const saved = await loadWork({ kind: "grafico", id: "g" });
  expect(saved.seed).toMatchObject({ exercise, snapshot: { values: { r: 0.9 }, y0: 3, view: "phase" } });
  const start = await loadWork({ kind: "exercicio", id: "e" });
  expect(start.seed).toMatchObject({ title: "Fóssil", exercise, snapshot: { latex: "N'=-kN" } });
  // Cada trabalho tem o próprio rascunho.
  expect(new Set([work, saved, start].map(({ seed }) => seed.draft)).size).toBe(3);
});

it("sem exercício, a solução abre como estudo próprio", async () => {
  answers["/submissions/s"] = { ...submission, exercise_id: null, params_json: { field: HEAT } };
  const { seed } = await loadWork({ kind: "solucao", id: "s" });
  expect(seed.exercise).toBeNull();
  expect(seed.field).toEqual(HEAT);
  expect(localSeed("calor").field).toEqual(HEAT);
});

it("não abre a solução sem o exercício a que ela pertence", async () => {
  delete answers["/exercises/e"];
  await expect(loadWork({ kind: "solucao", id: "s" })).rejects.toThrow("Exercício não encontrado.");
});
