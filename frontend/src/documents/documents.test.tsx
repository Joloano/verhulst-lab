import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Attachment, Classroom, User } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { DocumentViewer } from "./DocumentViewer";
import { isSelection, stackIndexes, toCropRect, toPixels } from "./geometry";

const { crop } = vi.hoisted(() => ({ crop: vi.fn() }));
vi.mock("./source", () => ({
  openDocument: async () => ({
    pageCount: 2,
    pageSize: async () => ({ width: 600, height: 800 }),
    render: async () => {},
    crop,
    close: () => {},
  }),
}));
vi.mock("plotly.js-basic-dist-min", () => ({
  default: {
    react: vi.fn(), purge: vi.fn(), relayout: vi.fn(),
    toImage: async () => `data:image/png;base64,${btoa("png")}`,
  },
}));
vi.mock("../math/MathField", () => ({
  MathField: (props: { value: string; label: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

describe("geometria do recorte", () => {
  const page = { width: 600, height: 800 };

  it("normaliza em qualquer direção de arraste", () => {
    const expected = { x: 0.1, y: 0.25, w: 0.4, h: 0.25 };
    for (const [a, b] of [
      [{ x: 60, y: 200 }, { x: 300, y: 400 }],
      [{ x: 300, y: 400 }, { x: 60, y: 200 }],
    ] as const) {
      const rect = toCropRect(a, b, page);
      for (const key of ["x", "y", "w", "h"] as const) {
        expect(rect[key]).toBeCloseTo(expected[key], 10);
      }
    }
  });

  it("limita à página e não depende do zoom", () => {
    expect(toCropRect({ x: -50, y: -10 }, { x: 900, y: 900 }, page)).toEqual({
      x: 0, y: 0, w: 1, h: 1,
    });
    const zoomed = toCropRect({ x: 120, y: 400 }, { x: 600, y: 800 }, { width: 1200, height: 1600 });
    expect(zoomed).toEqual(toCropRect({ x: 60, y: 200 }, { x: 300, y: 400 }, page));
  });

  it("afasta pinos que ficariam sobrepostos", () => {
    const rect = { x: 0.1, y: 0.1, w: 0.3, h: 0.1 };
    const far = { ...rect, y: 0.6 };
    expect(stackIndexes([rect, far, rect, { ...rect, x: 0.11 }], page, 24)).toEqual([0, 0, 1, 2]);
  });

  it("ignora cliques e cobre os pixels inteiros da fonte", () => {
    expect(isSelection({ x: 0, y: 0, w: 0.005, h: 0.5 }, page)).toBe(false);
    expect(toPixels({ x: 0.1, y: 0.1, w: 0.9, h: 0.9 }, { width: 999, height: 101 })).toEqual({
      left: 99, top: 10, width: 900, height: 91,
    });
  });
});

const student: User = { id: "s", name: "Ana", role: "STUDENT", email: "a@example.com", registration: "20260001", must_change_password: false, created_by_id: null, muted_notices: []  };
const professor = { id: "p", name: "Helena", role: "PROFESSOR" as const };
const classroom: Classroom = {
  id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M", archived_at: null, professor,
};
const attachment: Attachment = {
  id: "att", original_filename: "lista.pdf", mime_type: "application/pdf",
  size_bytes: 10, page_count: 2,
};
const equation = {
  equation_type: "ODE_1ST" as const, dependent_var: "P", independent_var: "t",
  rhs_expression: "r * P", analytic_closed_form: null, isolated_latex: null,
  detected_parameters: [{ name: "r", default: 0.5, min: 0, max: 3, step: 0.01 }],
};
const saved: SavedGraph = {
  id: "g", classroom_id: "c", author: student, exercise_id: "e", exercise_title: "Lista", source_attachment_id: "att",
  source_page_number: 1, crop_rect: { x: 0.1, y: 0.25, w: 0.4, h: 0.25 }, raw_ocr_latex: null,
  confirmed_latex: "P'=rP", equation_type: "ODE_1ST", rhs_expression: "r * P",
  params_json: { values: { r: 0.9 } }, view_config_json: { view: "phase" },
  title: "Crescimento", private: false, created_at: "2026-12-23T12:00:00Z",
};

let graphs: SavedGraph[];
let ocr: () => Response;
let posted: FormData | null;
const onClose = vi.fn();

beforeEach(() => {
  graphs = [];
  posted = null;
  onClose.mockReset();
  crop.mockReset().mockResolvedValue(new Blob(["recorte"], { type: "image/png" }));
  ocr = () =>
    Response.json({ raw_latex: "P'=rP", confidence: 0.9, parsed_math: equation, warnings: [] });
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(100, 50, 600, 800),
  );
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input.replace("/api/v1", "")}`;
    switch (key) {
      case "GET /attachments/att/file":
        return new Response("pdf");
      case "GET /attachments/att/graphs":
        return Response.json(graphs);
      case "POST /ocr/equation":
        return ocr();
      case "POST /math/parse":
        return Response.json(equation);
      case "POST /classrooms/c/graphs":
        posted = init.body as FormData;
        graphs = [saved];
        return Response.json(saved, { status: 201 });
      case "DELETE /graphs/g":
        graphs = [];
        return new Response(null, { status: 204 });
      default:
        throw new Error(`Rota não simulada: ${key}`);
    }
  });
});

const open = () =>
  render(
    <DocumentViewer
      user={student}
      classroom={classroom}
      attachment={attachment}
      exerciseId="e"
      onOpenInStudio={vi.fn()}
      onClose={onClose}
    />,
  );

async function selectEquation() {
  await waitFor(() => expect(screen.getByRole("button", { name: /Recortar equação/ })).toBeEnabled());
  await userEvent.keyboard("s");
  const overlay = await screen.findByTestId("crop-overlay");
  fireEvent.pointerDown(overlay, { button: 0, pointerId: 1, clientX: 160, clientY: 250 });
  fireEvent.pointerMove(overlay, { pointerId: 1, clientX: 300, clientY: 300 });
  fireEvent.pointerUp(overlay, { pointerId: 1, clientX: 400, clientY: 450 });
}

it("recorta, lê, salva com coordenadas normalizadas e mostra o pino", async () => {
  open();
  await selectEquation();
  expect(await screen.findByLabelText("Equação")).toHaveValue("P'=rP");
  expect(crop.mock.calls[0]?.[0]).toBe(1);
  expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();

  const save = screen.getByRole("button", { name: "Salvar gráfico" });
  await waitFor(() => expect(save).toBeEnabled());
  await userEvent.click(save);
  const pin = await screen.findByRole("button", { name: "Abrir gráfico: Crescimento" });
  expect(pin).toHaveStyle({ left: "50%", top: "25%" });

  const form = posted as unknown as FormData;
  const rect = JSON.parse(String(form.get("crop_rect"))) as Record<string, number>;
  expect(rect["x"]).toBeCloseTo(0.1);
  expect(rect["y"]).toBeCloseTo(0.25);
  expect(rect["w"]).toBeCloseTo(0.4);
  expect(rect["h"]).toBeCloseTo(0.25);
  expect(form.get("source_page_number")).toBe("1");
  expect(form.get("source_attachment_id")).toBe("att");
  expect(form.get("snapshot")).toBeInstanceOf(File);
});

it("permite digitar a equação quando a leitura falha", async () => {
  ocr = () => Response.json({ detail: "Nenhuma equação reconhecida." }, { status: 422 });
  open();
  await selectEquation();
  expect(await screen.findByText("Nenhuma equação reconhecida.")).toBeInTheDocument();
  // A mesma imagem daria a mesma resposta.
  expect(screen.queryByRole("button", { name: "Ler de novo" })).not.toBeInTheDocument();
  const save = screen.getByRole("button", { name: "Salvar gráfico" });
  expect(save).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Equação"), "P'=rP");
  await waitFor(() => expect(save).toBeEnabled());
  await userEvent.click(save);
  await waitFor(() => expect(posted?.has("raw_ocr_latex")).toBe(false));
});

it("mostra o aviso da leitura, e o motivo de não haver gráfico só no campo", async () => {
  const warnings = ["Leitura incerta.", "Símbolo inesperado."];
  ocr = () => Response.json({ raw_latex: "P'=rP", confidence: 0.5, parsed_math: null, warnings });
  open();
  await selectEquation();
  expect(await screen.findByText("Leitura incerta.")).toBeInTheDocument();
  expect(screen.queryByText("Símbolo inesperado.")).not.toBeInTheDocument();
});

it("lê de novo o mesmo recorte quando o leitor estava ocupado", async () => {
  const good = ocr;
  ocr = () => Response.json({ detail: "O leitor de equações está ocupado." }, { status: 503 });
  open();
  await selectEquation();
  expect(await screen.findByText("O leitor de equações está ocupado.")).toBeInTheDocument();
  ocr = good;
  await userEvent.click(screen.getByRole("button", { name: "Ler de novo" }));
  expect(await screen.findByLabelText("Equação")).toHaveValue("P'=rP");
  expect(crop).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Ler de novo" })).not.toBeInTheDocument();
});

it("não ativa o atalho S enquanto a pessoa digita", async () => {
  open();
  await selectEquation();
  await userEvent.type(await screen.findByLabelText("Nome do gráfico"), "s");
  expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();
});

it("reabre o pino com os parâmetros salvos, só na página dele, e permite excluir", async () => {
  graphs = [saved];
  open();
  await userEvent.click(await screen.findByRole("button", { name: "Abrir gráfico: Crescimento" }));
  const drawer = screen.getByRole("complementary", { name: "Crescimento" });
  expect(await within(drawer).findByRole("slider", { name: "r" })).toHaveValue("0.9");
  expect(within(drawer).getByRole("tab", { name: "Linha de Fase", selected: true })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Próxima página" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /Abrir gráfico/ })).toBeNull());
  await userEvent.click(within(drawer).getByRole("button", { name: "Excluir gráfico" }));
  await userEvent.click(within(drawer).getByRole("button", { name: "Excluir" }));
  await waitFor(() => expect(drawer).not.toBeInTheDocument());
});

it("Esc cancela o recorte antes de fechar o documento", async () => {
  open();
  await waitFor(() => expect(screen.getByRole("button", { name: /Recortar equação/ })).toBeEnabled());
  await userEvent.keyboard("s");
  await screen.findByTestId("crop-overlay");
  const dialog = screen.getByRole("dialog");
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledOnce();
});
