import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Exercise, Submission } from "../api/classrooms";
import { fitWidth } from "../documents/FittedPage";
import { Presentation } from "./Presentation";

const opened = vi.fn();
vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react: vi.fn(), purge: vi.fn(), toImage: vi.fn(), relayout: vi.fn() },
}));
vi.mock("../documents/useDocumentSource", async () => {
  const { useEffect } = await import("react");
  return {
    useDocumentSource: ({ id }: { id: string }) => {
      useEffect(() => void opened(id), [id]);
      return { source: null, error: null, reload: vi.fn() };
    },
  };
});

const author = { id: "a", name: "Ana", role: "STUDENT" as const };
const file = (id: string, page_count: number | null) => ({
  id, original_filename: `${id}.arquivo`, mime_type: "x", size_bytes: 1, page_count,
});
const exercise: Exercise = {
  type: "EXERCISE", id: "e", classroom_id: "c", author, title: "Fóssil", statement_md: "Quando ele morreu?",
  canonical_latex: null, default_params: {}, attachments: [], round: null, model_hidden: false, created_at: "2026-12-23T12:00:00Z",
};
const submission: Submission = {
  type: "SUBMISSION", id: "s", classroom_id: "c", exercise_id: "e", author, kind: "PDF",
  title: "No papel", steps_md: "", theory_md: "Meia-vida", equation_latex: null, params_json: {},
  visibility: "CLASS_FEED", sealed_until: null, locked: false, edited_at: null, attachments: [file("conta", 2)], comment_count: 0,
  created_at: "2026-12-23T12:00:00Z",
};

let answers: Record<string, unknown>;
beforeEach(() => {
  opened.mockReset();
  answers = { "/submissions/s": submission, "/exercises/e": exercise };
  vi.stubGlobal("fetch", async (input: string) => Response.json(answers[input.replace("/api/v1", "")]));
});

const show = () => render(<Presentation submissionId="s" onClose={vi.fn()} />);
/** As setas são testadas no navegador: o jsdom não põe o foco no diálogo. */
const next = () => userEvent.click(screen.getByRole("button", { name: "Avançar" }));

it("apresenta o PDF uma página por vez, sem reabrir o arquivo", async () => {
  show();
  expect(await screen.findByText("Quando ele morreu?")).toBeInTheDocument();
  expect(screen.getByText("1 de 4")).toBeInTheDocument();
  await next();
  expect(screen.getByText("Meia-vida")).toBeInTheDocument();
  await next();
  expect(screen.getByRole("heading", { name: "A solução" })).toBeInTheDocument();
  await next();
  expect(screen.getByText("4 de 4")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Avançar" })).toBeDisabled();
  expect(opened.mock.calls).toEqual([["conta"]]);
});

it("avisa onde está o enunciado que só existe em anexo", async () => {
  answers["/exercises/e"] = { ...exercise, statement_md: "" };
  show();
  expect(await screen.findByText(/O enunciado está no anexo do exercício/)).toBeInTheDocument();
});

it("não repete o PDF gerado pelo Estúdio, que já tem passos e gráfico", async () => {
  answers["/submissions/s"] = { ...submission, exercise_id: null, equation_latex: "N'=-kN", steps_md: "Separei." };
  show();
  expect(await screen.findByText("1 de 3")).toBeInTheDocument();
  expect(opened).not.toHaveBeenCalled();
});

it("mostra a página inteira na área, ou na largura toda quando ampliada", () => {
  const screenArea = { width: 1600, height: 800 };
  expect(fitWidth(screenArea, { width: 595, height: 842 }, false)).toBe(565);
  expect(fitWidth(screenArea, { width: 4000, height: 1000 }, false)).toBe(1600);
  expect(fitWidth(screenArea, { width: 595, height: 842 }, true)).toBe(1600);
});
