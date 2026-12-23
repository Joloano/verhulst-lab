import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { Library } from "./Library";

vi.mock("../documents/DocumentViewer", () => ({
  DocumentViewer: (props: { initialGraphId: string; initialPage: number }) => (
    <div role="dialog">{`${props.initialGraphId} na página ${props.initialPage}`}</div>
  ),
}));

const ana: User = { id: "a", name: "Ana", role: "STUDENT", email: "a@example.com", registration: "20260001", must_change_password: false, created_by_id: null  };
const bruno = { id: "b", name: "Bruno", role: "STUDENT" as const };
const classroom: Classroom = {
  id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M", professor: bruno,
};
const base: SavedGraph = {
  id: "g1", classroom_id: "c", author: ana, exercise_id: "e", exercise_title: "Lista 1",
  source_attachment_id: null, source_page_number: null, crop_rect: null, raw_ocr_latex: null,
  confirmed_latex: "P'=rP", equation_type: "ODE_1ST", rhs_expression: "r * P",
  params_json: { values: { r: 0.9 }, y0: 3 }, view_config_json: { view: "phase" },
  title: "Do Estúdio", created_at: "2026-12-23T12:00:00Z",
};
const cropped: SavedGraph = {
  ...base, id: "g2", title: "Do recorte", author: bruno, exercise_id: null, exercise_title: null,
  source_attachment_id: "att", source_page_number: 2, crop_rect: { x: 0, y: 0, w: 1, h: 1 },
};

let graphs: SavedGraph[];
const onOpenInStudio = vi.fn();

beforeEach(() => {
  graphs = [base, cropped];
  onOpenInStudio.mockReset();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal("fetch", async (input: string) => {
    const path = input.replace("/api/v1", "");
    if (path === "/classrooms/c/graphs") return Response.json(graphs);
    if (path === "/attachments/att") return Response.json({ id: "att" });
    return new Response("png");
  });
});

const open = () =>
  render(<Library user={ana} classroom={classroom} onOpenInStudio={onOpenInStudio} />);

it("filtra por exercício, autor e origem", async () => {
  open();
  await screen.findByText("Do Estúdio");
  expect(screen.getByRole("status")).toHaveTextContent("2 de 2");
  await userEvent.selectOptions(screen.getByLabelText("Origem"), "crop");
  expect(screen.queryByText("Do Estúdio")).not.toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Autor"), "Ana");
  expect(screen.getByText("Nenhum gráfico com estes filtros.")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Origem"), "");
  await userEvent.selectOptions(screen.getByLabelText("Exercício"), "Lista 1");
  expect(screen.getByText("Do Estúdio")).toBeInTheDocument();
});

it("abre no Estúdio com os parâmetros salvos", async () => {
  open();
  const row = (await screen.findByText("Do Estúdio")).closest("li") as HTMLElement;
  expect(within(row).queryByRole("button", { name: "Ver no documento" })).toBeNull();
  await userEvent.click(within(row).getByRole("button", { name: "Abrir no Estúdio" }));
  expect(onOpenInStudio).toHaveBeenCalledWith(
    expect.objectContaining({
      exerciseId: "e",
      snapshot: expect.objectContaining({ values: { r: 0.9 }, y0: 3, view: "phase" }),
    }),
  );
});

it("volta ao documento na página e no gráfico do recorte", async () => {
  open();
  await userEvent.click(await screen.findByRole("button", { name: "Ver no documento" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("g2 na página 2");
});

it("orienta quando a biblioteca está vazia", async () => {
  graphs = [];
  open();
  expect(await screen.findByText(/Nenhum gráfico salvo/)).toBeInTheDocument();
});
