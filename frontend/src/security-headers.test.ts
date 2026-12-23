// @vitest-environment node
import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import headers from "../security-headers.json";

it("o nginx envia as mesmas proteções testadas na prévia", () => {
  const nginx = readFileSync(new URL("../../deploy/nginx.conf", import.meta.url), "utf-8");
  for (const [name, value] of Object.entries(headers)) {
    expect(nginx).toContain(`add_header ${name} "${value}" always;`);
  }
});

it("a política não permite script embutido nem eval", () => {
  const scripts = /script-src ([^;]+)/.exec(headers["Content-Security-Policy"])?.[1] ?? "";
  expect(scripts).not.toContain("unsafe-inline");
  expect(scripts).not.toContain("'unsafe-eval'");
  expect(scripts).not.toContain("*");
});
