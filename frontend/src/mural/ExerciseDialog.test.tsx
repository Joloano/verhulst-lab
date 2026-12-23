import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Exercise } from "../api/classrooms";
import { ExerciseDialog } from "./ExerciseDialog";

vi.mock("../writing/RichText", () => ({ RichText: () => null }));
vi.mock("../math/MathField", () => ({
  MathField: (props: { value: string; label: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

let sent: FormData | string | null;
beforeEach(() => {
  sent = null;
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    sent = init.body as FormData | string;
    return Response.json({ id: "x" }, { status: 201 });
  });
});

const option = () => screen.queryByRole("checkbox", { name: /Entregar a equação pronta à turma/ });
const show = (exercise?: Exercise) =>
  render(<ExerciseDialog classroomId="c" exercise={exercise} onClose={vi.fn()} onSaved={vi.fn()} />);

it("problema pronto guarda a equação só para o professor, salvo se ele a entregar", async () => {
  show();
  // Sem equação, não há o que entregar.
  expect(option()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Escolher um problema pronto" }));
  await userEvent.click(screen.getByText("Quando este animal morreu?"));
  await userEvent.click(screen.getByRole("button", { name: "Usar este problema: Quando este animal morreu?" }));
  expect(screen.getByLabelText("Equação do modelo")).toHaveValue(String.raw`\frac{dN}{dt}=-kN`);
  expect(option()).not.toBeChecked();
  expect(screen.getByText(/Só você a vê/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Publicar exercício" }));
  await waitFor(() => expect(sent).not.toBeNull());
  expect((sent as FormData).get("shares_model")).toBe("false");
});

it("a equação escrita pelo professor vai para a turma, e editar mantém a escolha", async () => {
  const first = show();
  await userEvent.type(screen.getByLabelText("Equação do modelo"), "y'=y");
  expect(option()).toBeChecked();
  first.unmount();

  show({
    type: "EXERCISE", id: "e", classroom_id: "c", title: "Lago", statement_md: "", canonical_latex: "y'=y",
    author: { id: "p", name: "Helena", role: "PROFESSOR" }, default_params: {}, model_hidden: true,
    round: null, attachments: [], created_at: "2026-12-23T12:00:00Z",
  });
  expect(option()).not.toBeChecked();
  await userEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(sent).not.toBeNull());
  expect(JSON.parse(String(sent))).toMatchObject({ canonical_latex: "y'=y", shares_model: false });
});
