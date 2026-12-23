/// <reference types="vite/client" />

/** O pacote reduzido não traz tipos; valem os do completo, que não entra no build. */
declare module "plotly.js-basic-dist-min" {
  export * from "plotly.js-dist-min";
}
