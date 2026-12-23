import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { errorMessage } from "../api/client";
import { browser, lazyPage, Part } from "./parts";

const reload = vi.spyOn(browser, "reload").mockImplementation(() => {});
let isOnline: boolean;

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  isOnline = true;
  // O React registra no console os erros que uma barreira contém.
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => {
    if (!isOnline) throw new TypeError("sem rede");
    return new Response(null);
  });
});

const missing = () =>
  Promise.reject(new TypeError("Failed to fetch dynamically imported module: /assets/Mural-1.js"));
const arrived = async () => () => <p>O mural</p>;

/** Abre a aba em uma página recém-carregada. */
function open(load: () => Promise<ComponentType>, name = "mural") {
  cleanup();
  const Page = lazyPage(name, load);
  render(<Part><Page /></Part>);
}

describe("quando o arquivo de uma aba não chega", () => {
  it("recarrega a página sozinha uma única vez e, se não bastar, explica", async () => {
    open(missing);
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.getByText("Carregando…")).toBeInTheDocument();

    open(missing);
    expect(await screen.findByRole("alert")).toHaveTextContent(/não pôde ser baixada/);
    // Outra aba que chega não autoriza esta a recarregar de novo.
    open(arrived, "aulas");
    expect(await screen.findByText("O mural")).toBeInTheDocument();
    open(missing);
    await userEvent.click(await screen.findByRole("button", { name: "Recarregar a página" }));
    expect(reload).toHaveBeenCalledTimes(2);

    // Resolvido o problema, a próxima atualização do sistema volta a recarregar sozinha.
    open(arrived);
    expect(await screen.findByText("O mural")).toBeInTheDocument();
    open(missing);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(3));
  });

  it("sem rede, não troca o sistema pela tela de erro do navegador", async () => {
    isOnline = false;
    open(missing);
    expect(await screen.findByRole("alert")).toHaveTextContent(/a conexão falhou/);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    "Failed to fetch dynamically imported module: https://a/b.js",
    "error loading dynamically imported module: https://a/b.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/a.css",
  ])("reconhece a mensagem de cada navegador: %s", (message) => {
    expect(errorMessage(new TypeError(message))).toMatch(/Recarregue a página/);
  });
});

it.each([
  ["ao iniciar", () => Promise.reject(new Error("defeito"))],
  ["ao desenhar", async () => () => {
    throw new Error("defeito");
  }],
])("contém um defeito da própria aba, %s, sem recarregar", async (_, load) => {
  open(load);
  expect(await screen.findByRole("alert")).toHaveTextContent(/^Esta parte parou de funcionar/);
  expect(reload).not.toHaveBeenCalled();
});
