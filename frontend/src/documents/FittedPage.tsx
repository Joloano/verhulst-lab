import { ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Attachment } from "../api/classrooms";
import { Button } from "../ui/Button";
import { useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import type { Size } from "./geometry";
import { PageView } from "./PageView";
import { useDocumentSource } from "./useDocumentSource";

/** Largura em que a página cabe inteira na área; ampliada, ela ocupa toda a largura. */
export function fitWidth(area: Size, page: Size, enlarged: boolean): number {
  const whole = Math.min(area.width, (area.height * page.width) / page.height);
  return Math.max(160, Math.floor(enlarged ? area.width : whole));
}

/** Uma página de um anexo, do tamanho da área disponível, para mostrar à turma. */
export function FittedPage({ attachment, page }: { attachment: Attachment; page: number }) {
  const { source, error, reload } = useDocumentSource(attachment);
  const size = useResource(source && `${attachment.id}:${page}`, () =>
    source ? source.pageSize(page) : Promise.reject(new Error("Documento fechado")),
  );
  const area = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<Size | null>(null);
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setAvailable({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [page]);

  const pages = attachment.page_count ?? 1;
  const failure = error ?? size.error;
  return (
    <div className="flex h-full min-h-80 flex-col gap-2">
      {/* Na linha do título da cena, para a página ficar com o resto da altura. */}
      <Button size="sm" className="-mt-12 self-end" onClick={() => setEnlarged(!enlarged)}>
        {enlarged ? (
          <ZoomOut size={16} aria-hidden="true" />
        ) : (
          <ZoomIn size={16} aria-hidden="true" />
        )}
        {enlarged ? "Ver inteira" : "Ampliar"}
      </Button>
      {/* A barra de rolagem reservada evita que a página encolha e cresça sem parar. */}
      <div ref={area} className="min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]">
        {failure ? (
          <LoadError message={failure} onRetry={error ? reload : size.reload} />
        ) : source && size.data && available ? (
          <div
            role="img"
            aria-label={`${attachment.original_filename}${pages > 1 ? `, página ${page} de ${pages}` : ""}`}
          >
            <PageView
              source={source}
              page={page}
              width={fitWidth(available, size.data, enlarged)}
              pins={[]}
              activePinId={null}
              onPin={() => {}}
            />
          </div>
        ) : (
          <Loading label="Abrindo o arquivo…" />
        )}
      </div>
    </div>
  );
}
