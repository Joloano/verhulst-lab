import { useEffect, useState } from "react";

import type { Attachment } from "../api/classrooms";
import { requestBlob } from "../api/client";
import { useResource } from "../ui/hooks";
import { type DocumentSource, openDocument } from "./source";

/** Baixa e abre um anexo; fecha-o ao trocar de anexo ou sair da tela. */
export function useDocumentSource(attachment: Attachment) {
  const [source, setSource] = useState<DocumentSource | null>(null);
  const { data, error, reload } = useResource(attachment.id, async () =>
    openDocument(await requestBlob(`/attachments/${attachment.id}/file`), attachment.mime_type),
  );
  useEffect(() => {
    setSource(data);
    return () => data?.close();
  }, [data]);
  return { source, error, reload };
}
