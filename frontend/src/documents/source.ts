import type { CropRect } from "../api/graphs";
import { type Size, toPixels } from "./geometry";

export interface DocumentSource {
  pageCount: number;
  /** Tamanho da página em unidades próprias; só a proporção importa na tela. */
  pageSize(page: number): Promise<Size>;
  /** Desenha a página com `width` pixels de largura. Rejeita se `signal` abortar. */
  render(page: number, canvas: HTMLCanvasElement, width: number, signal: AbortSignal): Promise<void>;
  /** PNG do recorte em alta densidade, independente do zoom da tela. */
  crop(page: number, rect: CropRect): Promise<Blob>;
  close(): void;
}

/** Escala do recorte de PDF em relação a 72 dpi; a especificação exige pelo menos 2. */
const PDF_CROP_SCALE = 4;
/** Lado máximo do recorte enviado ao OCR. */
const MAX_CROP_SIDE = 4000;

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Falha ao recortar a imagem"))),
      "image/png",
    );
  });
}

function createCanvas({ width, height }: Size) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas indisponível neste navegador");
  return { canvas, context };
}

async function openPdf(blob: Blob): Promise<DocumentSource> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: await blob.arrayBuffer() });
  const pdf = await task.promise;

  return {
    pageCount: pdf.numPages,
    async pageSize(number) {
      const { width, height } = (await pdf.getPage(number)).getViewport({ scale: 1 });
      return { width, height };
    },
    async render(number, canvas, width, signal) {
      const page = await pdf.getPage(number);
      signal.throwIfAborted();
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const rendering = page.render({ canvas, viewport });
      const cancel = () => rendering.cancel();
      signal.addEventListener("abort", cancel, { once: true });
      try {
        await rendering.promise;
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
    async crop(number, rect) {
      const page = await pdf.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const longest = Math.max(rect.w * base.width, rect.h * base.height);
      const scale = Math.max(2, Math.min(PDF_CROP_SCALE, MAX_CROP_SIDE / longest));
      const area = toPixels(rect, page.getViewport({ scale }));
      const { canvas } = createCanvas(area);
      // Renderiza de novo só a região, em vez de ampliar o que está na tela.
      const viewport = page.getViewport({ scale, offsetX: -area.left, offsetY: -area.top });
      await page.render({ canvas, viewport }).promise;
      return toPng(canvas);
    },
    close: () => void task.destroy(),
  };
}

async function openImage(blob: Blob): Promise<DocumentSource> {
  // Aplica a orientação EXIF, comum em fotos de celular.
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const size = { width: bitmap.width, height: bitmap.height };
  return {
    pageCount: 1,
    pageSize: async () => size,
    async render(_page, canvas, width) {
      const scale = Math.min(1, width / size.width);
      canvas.width = Math.round(size.width * scale);
      canvas.height = Math.round(size.height * scale);
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    },
    async crop(_page, rect) {
      const { left, top, width, height } = toPixels(rect, size);
      const { canvas, context } = createCanvas({ width, height });
      context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
      return toPng(canvas);
    },
    close: () => bitmap.close(),
  };
}

export const openDocument = (blob: Blob, mimeType: string): Promise<DocumentSource> =>
  mimeType === "application/pdf" ? openPdf(blob) : openImage(blob);
