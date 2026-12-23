import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import mathjax from "mathjax-full/package.json" with { type: "json" };
import { defineConfig } from "vitest/config";

import securityHeaders from "./security-headers.json" with { type: "json" };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Sem isto, o MathJax descobre a própria versão com `eval("require")`.
  define: { PACKAGE_VERSION: JSON.stringify(mathjax.version) },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": process.env["API_URL"] ?? "http://localhost:8000" },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Separados: exibir fórmulas usa só o MathJax; o MathLive entra ao digitar.
          groups: [
            { name: "mathlive", test: /node_modules[\\/]mathlive/ },
            { name: "mathjax", test: /node_modules[\\/]mathjax-full/ },
          ],
        },
      },
    },
  },
  // A prévia usa as mesmas proteções da produção; assim os testes E2E rodam sob a CSP real.
  preview: { headers: securityHeaders },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
