import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { HandwritingDialog } from "./HandwritingDialog";
import * as ink from "./ink";

it.each([
  ["equation", true],
  ["step", false],
] as const)("em %s, dizer por que não há gráfico: %s", async (purpose, explains) => {
  vi.spyOn(ink, "inkToPng").mockResolvedValue(new Blob(["png"]));
  HTMLElement.prototype.setPointerCapture = vi.fn();
  const warnings = ["Leitura incerta.", "Falta o sinal de igual."];
  vi.stubGlobal("fetch", async () =>
    Response.json({ raw_latex: "x^2", confidence: 0.5, parsed_math: null, warnings }),
  );
  render(<HandwritingDialog purpose={purpose} onUse={vi.fn()} onClose={vi.fn()} />);
  const pad = screen.getByRole("img", { name: "Área para escrever a conta à mão" });
  fireEvent.pointerDown(pad, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(pad, { pointerId: 1 });
  await userEvent.click(screen.getByRole("button", { name: "Ler o que escrevi" }));
  expect(await screen.findByText("Leitura incerta.")).toBeInTheDocument();
  expect(screen.queryAllByText("Falta o sinal de igual.")).toHaveLength(explains ? 1 : 0);
});
