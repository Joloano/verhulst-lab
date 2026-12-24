import { ArrowUp, Upload, X } from "lucide-react";
import { useId, useState } from "react";

import { Button, buttonClass } from "../ui/Button";
import { FormError } from "../ui/form";
import { ACCEPTED_FILES, formatSize } from "./format";
import { MAX_PHOTOS } from "./photos";

interface Props {
  label: string;
  hint: string;
  required: boolean;
  files: File[];
  onChange: (files: File[]) => void;
}

const isPdf = (file: File) => file.type === "application/pdf";

/**
 * Um PDF ou várias fotos, uma por página. Escolher de novo acrescenta: pela câmera do celular, as
 * fotos vêm uma por vez.
 */
export function FilePicker({ label, hint, required, files, onChange }: Props) {
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  function add(picked: File[]) {
    setError(null);
    const pdf = picked.find(isPdf);
    if (pdf) {
      if (picked.length > 1) setError("Envie um PDF por vez, ou só fotos.");
      else onChange([pdf]);
      return;
    }
    const photos = [...files.filter((file) => !isPdf(file)), ...picked];
    if (photos.length > MAX_PHOTOS) setError(`São até ${MAX_PHOTOS} fotos. Junte-as em um PDF.`);
    else onChange(photos);
  }

  return (
    <div className="space-y-2 text-sm">
      <span id={`${id}-label`} className="mb-1 block font-medium">
        {label}
      </span>
      <label
        className={`${buttonClass} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}
      >
        <Upload size={16} aria-hidden="true" />
        <span id={`${id}-action`}>
          {files.length > 0 && !files.some(isPdf) ? "Acrescentar foto" : "Escolher fotos ou PDF"}
        </span>
        <input
          type="file"
          multiple
          accept={ACCEPTED_FILES}
          required={required && files.length === 0}
          aria-labelledby={`${id}-label ${id}-action`}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            add([...(event.target.files ?? [])]);
            // Permite escolher de novo um arquivo que foi tirado da lista.
            event.target.value = "";
          }}
          className="sr-only"
        />
      </label>
      <span id={`${id}-hint`} className="block text-muted">
        {hint}
      </span>
      {files.length > 0 && (
        <ol aria-label="Arquivos escolhidos" className="border-t border-border">
          {files.map((file, i) => (
            <li
              key={`${file.name}-${file.lastModified}-${i}`}
              className="flex items-center gap-2 border-b border-border py-1.5"
            >
              {files.length > 1 && <span className="num w-5 text-muted">{i + 1}.</span>}
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="num text-xs text-muted">{formatSize(file.size)}</span>
              {i > 0 && (
                <Button
                  size="sm"
                  aria-label={`Subir ${file.name}`}
                  onClick={() => {
                    const next = [...files];
                    next.splice(i - 1, 0, ...next.splice(i, 1));
                    onChange(next);
                  }}
                >
                  <ArrowUp size={14} aria-hidden="true" />
                </Button>
              )}
              <Button
                size="sm"
                aria-label={`Tirar ${file.name}`}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              >
                <X size={14} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <FormError message={error} />
    </div>
  );
}
