import { ApiError } from "../api/client";
import { formatSize } from "./format";

export const MAX_PHOTOS = 10;
const MAX_TOTAL = 15 * 1024 ** 2;
/** Uma foto menor do que isto sobe como está. */
const SMALL = 1.5 * 1024 ** 2;
/** Dá uns 250 pontos por polegada em uma folha A4. */
const MAX_SIDE = 3000;

/**
 * Reduz a foto antes de enviar: várias páginas passariam do limite, e a internet do celular é
 * lenta. De quebra, a localização nem sai do aparelho.
 */
export async function reducePhoto(file: File): Promise<File> {
  if (file.size <= SMALL) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    // O JPEG não tem transparência, que sairia preta.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.85);
    });
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/(\.\w+)?$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    // O navegador não abriu a imagem. O servidor diz se ela serve.
    return file;
  }
}

/** Uma por vez, para não encher a memória do celular. */
export async function prepareFiles(files: readonly File[]): Promise<File[]> {
  const ready: File[] = [];
  for (const file of files) {
    ready.push(file.type.startsWith("image/") ? await reducePhoto(file) : file);
  }
  const total = ready.reduce((sum, { size }) => sum + size, 0);
  if (total > MAX_TOTAL) {
    const excess = `${ready.length > 1 ? "Os arquivos somam" : "O arquivo tem"} ${formatSize(total)}`;
    throw new ApiError(`${excess}, e o limite é ${formatSize(MAX_TOTAL)}.`, 413);
  }
  return ready;
}
