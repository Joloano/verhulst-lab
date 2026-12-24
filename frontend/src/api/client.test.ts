import { expect, it } from "vitest";

import { ApiError, isTemporary } from "./client";

it.each([
  [0, true],
  [429, true],
  [500, true],
  [503, true],
  [403, false],
  [404, false],
  [422, false],
])("a falha %i costuma passar sozinha: %s", (status, expected) => {
  expect(isTemporary(new ApiError("", status))).toBe(expected);
});

it("um defeito da tela não é passageiro", () => {
  expect(isTemporary(new TypeError("x"))).toBe(false);
});
