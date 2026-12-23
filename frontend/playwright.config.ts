import { defineConfig } from "@playwright/test";

const WEB = "http://localhost:4174";
// O gate informa o Python do ambiente virtual; fora dele, vale o do PATH.
const python = process.env["PYTHON"] ?? "python";

const channel = process.env["PLAYWRIGHT_CHANNEL"] ?? "chrome";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Os três fluxos compartilham a mesma turma e rodam em ordem.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: WEB,
    // Usa o Chrome já instalado; defina PLAYWRIGHT_CHANNEL="" para o Chromium do Playwright.
    ...(channel ? { channel } : {}),
    trace: "retain-on-failure",
    viewport: { width: 1366, height: 820 },
  },
  webServer: [
    {
      command: `"${python}" -m scripts.e2e_server`,
      cwd: "../backend",
      url: "http://localhost:8001/health",
      timeout: 90_000,
    },
    {
      command: "npm run build && npm run preview -- --port 4174 --strictPort",
      env: { API_URL: "http://localhost:8001" },
      url: WEB,
      timeout: 90_000,
    },
  ],
});
