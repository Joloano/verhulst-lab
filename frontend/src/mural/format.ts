import { BookOpen, FileText, FlaskConical, Image as ImageIcon } from "lucide-react";

import type { FeedItem, SubmissionKind } from "../api/classrooms";

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
export const formatDate = (iso: string) => date.format(new Date(iso));
const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });
export const formatDay = (iso: string) => day.format(new Date(iso));

const KINDS: Record<SubmissionKind, string> = {
  INTERACTIVE: "Solução interativa",
  PDF: "Solução em PDF",
  IMAGE: "Solução em foto",
};
const ICONS = { INTERACTIVE: FlaskConical, PDF: FileText, IMAGE: ImageIcon };
export const kindIcon = (item: FeedItem) =>
  item.type === "EXERCISE" ? BookOpen : ICONS[item.kind];

export const kindLabel = (item: FeedItem) =>
  item.type === "EXERCISE" ? "Exercício" : KINDS[item.kind];

export function formatSize(bytes: number): string {
  const megabytes = bytes / 1024 ** 2;
  return megabytes >= 1
    ? `${megabytes.toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} kB`;
}

export const ACCEPTED_FILES = "application/pdf,image/png,image/jpeg,image/webp";
