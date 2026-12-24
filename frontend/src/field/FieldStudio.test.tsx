import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { FakeDrafts } from "../studio/fakeDrafts";
import { BLANK_SEED, seedFromGraph } from "../studio/seed";
import { FieldStudio } from "./FieldStudio";
import { HEAT, WAVE } from "./snapshot";

const { react, toImage } = vi.hoisted(() => ({ react: vi.fn(), toImage: vi.fn() }));
vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react, purge: vi.fn(), toImage, relayout: vi.fn() },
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

const user = { id: "u", name: "Ana", role: "STUDENT" } as User;
const classroom: Classroom = {
  id: "c",
  title: "EDO I",
  description: "",
  invite_code: "EDO-1234",
  professor: { id: "p", name: "Helena", role: "PROFESSOR" },
  archived_at: null,
};
const seed = { ...BLANK_SEED, field: HEAT };
let drafts: FakeDrafts;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  react.mockClear();
  toImage.mockReset().mockResolvedValue("data:image/png;base64,iVBORw0KGgo=");
  localStorage.clear();
  drafts = new FakeDrafts();
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async (url, init) =>
      drafts.answer(String(url), init) ?? Response.json({ rounds: [], students: [] }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

const open = (change: Partial<Parameters<typeof FieldStudio>[0]> = {}) =>
  render(
    <FieldStudio
      user={user}
      classroom={classroom}
      seed={seed}
      onSent={vi.fn()}
      onGraphSaved={vi.fn()}
      onLeave={vi.fn()}
      {...change}
    />,
  );
const drawn = () => (react.mock.lastCall?.[1] as { name: string }[]).map(({ name }) => name);

it("salva a figura com os instantes escolhidos, e o que a reabre", async () => {
  const onGraphSaved = vi.fn();
  open({ onGraphSaved });
  await userEvent.click(await screen.findByRole("tab", { name: "Instantes sobrepostos" }));
  await waitFor(() => expect(drawn()).toEqual(["t = 0, início", "t = 25", "t = 100", "t = 400"]));
  expect(screen.queryByRole("button", { name: "Voltar aos sugeridos" })).not.toBeInTheDocument();
  const second = screen.getByLabelText("Instante 2");
  await userEvent.clear(second);
  await userEvent.type(second, "60{Enter}");
  await waitFor(() => expect(drawn()).toEqual(["t = 0, início", "t = 25", "t = 60", "t = 400"]));

  await userEvent.click(screen.getByRole("button", { name: "Salvar gráfico" }));
  const name = screen.getByLabelText(/Nome do gráfico/);
  expect(name).toHaveValue("Calor em uma barra");
  const saving = screen.getAllByRole("button", { name: "Salvar gráfico" }).at(-1) as HTMLElement;
  await waitFor(() => expect(saving).toBeEnabled());
  await userEvent.click(saving);
  await waitFor(() => expect(onGraphSaved).toHaveBeenCalled());
  const [, sent] = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/graphs")) ?? [];
  const form = sent?.body as FormData;
  expect(form.get("confirmed_latex")).toContain("\\partial");
  const params = JSON.parse(String(form.get("params_json"))) as { field: typeof HEAT };
  expect(params.field).toEqual({ ...HEAT, instants: [25, 60, 400] });

  await userEvent.click(screen.getByRole("button", { name: "Voltar aos sugeridos" }));
  await waitFor(() => expect(drawn()).toContain("t = 100"));
});

it("recusa um instante que não é positivo", async () => {
  open();
  await userEvent.click(await screen.findByRole("tab", { name: "Instantes sobrepostos" }));
  const first = screen.getByLabelText("Instante 1");
  for (const wrong of ["-5", "0", ""]) {
    fireEvent.change(first, { target: { value: wrong } });
    fireEvent.blur(first);
    expect(first).toHaveValue(25);
  }
});

it("reabre o gráfico salvo na tela da corda", async () => {
  const field = { ...WAVE, instants: [1, 2], terms: 7 };
  const graph = {
    id: "g",
    title: "A corda",
    confirmed_latex: "u_{tt}",
    equation_type: "PDE",
    params_json: { field },
    view_config_json: {},
  } as unknown as SavedGraph;
  const saved = seedFromGraph(graph, null);
  expect(saved.field).toEqual(field);
  open({ seed: saved });
  expect(await screen.findByRole("tab", { name: "Corda vibrante" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByLabelText("Título da resolução")).toHaveValue("A corda");
  await userEvent.click(screen.getByRole("tab", { name: "Instantes sobrepostos" }));
  await waitFor(() => expect(drawn()).toEqual(["t = 0, início", "t = 1", "t = 2"]));
});

it("sem turma, dá para baixar, mas não para salvar nem publicar", async () => {
  open({ classroom: undefined });
  expect(await screen.findByRole("button", { name: "Baixar PDF" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Baixar PNG" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Salvar gráfico" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publicar no mural" })).not.toBeInTheDocument();
});

it("confere a fórmula dos coeficientes com os valores dos controles", async () => {
  open();
  await userEvent.click(await screen.findByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "b_n=..." } });
  const value = (expression: string) => [{ kind: "value", expression, variable: null }];
  const relation = { left: value("b_n"), right: value("2 * A / (n * pi) * (1 - (-1)^n)") };
  fetchMock.mockImplementationOnce(async () => Response.json([{ equation: null, relation }]));
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText("Coeficientes corretos")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: /Isoladas/ }));
  expect(await screen.findByText("Os coeficientes não conferem")).toBeInTheDocument();
});
