import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import { prepareFiles, reducePhoto } from "./photos";

const MB = 1024 ** 2;
const file = (size: number, name = "IMG_1.HEIC.png", type = "image/png") =>
  new File([new Uint8Array(size)], name, { type });

const drawn: number[][] = [];
let reduced: number;

beforeEach(() => {
  drawn.length = 0;
  reduced = 0.5 * MB;
  vi.stubGlobal("createImageBitmap", async () => ({ width: 6000, height: 4000, close: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect: vi.fn(),
    drawImage: (_: unknown, ...box: number[]) => drawn.push(box),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
    done(new Blob([new Uint8Array(reduced)], { type: "image/jpeg" })),
  );
});
afterEach(() => vi.restoreAllMocks());

it("reduz a foto grande, mantendo a proporção, e deixa a pequena como está", async () => {
  const small = file(1 * MB);
  expect(await reducePhoto(small)).toBe(small);
  const photo = await reducePhoto(file(5 * MB));
  expect(drawn).toEqual([[0, 0, 3000, 2000]]);
  expect([photo.name, photo.type, photo.size]).toEqual(["IMG_1.HEIC.jpg", "image/jpeg", 0.5 * MB]);
});

it("manda a original se a redução não ajuda ou se o navegador não abre a imagem", async () => {
  const photo = file(2 * MB);
  reduced = 3 * MB;
  expect(await reducePhoto(photo)).toBe(photo);
  vi.stubGlobal("createImageBitmap", async () => Promise.reject(new Error("formato")));
  expect(await reducePhoto(photo)).toBe(photo);
});

it("avisa antes de enviar quando o total passa do limite", async () => {
  const pages = await prepareFiles(Array.from({ length: 10 }, () => file(5 * MB)));
  expect(pages).toHaveLength(10);
  const pdf = file(16 * MB, "lista.pdf", "application/pdf");
  await expect(prepareFiles([pdf])).rejects.toThrow(
    new ApiError("O arquivo tem 16,0 MB, e o limite é 15,0 MB.", 413),
  );
});
