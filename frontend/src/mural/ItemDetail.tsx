import {
  ArrowLeft,
  CircleHelp,
  Crop,
  FileText,
  FlaskConical,
  Lock,
  Pencil,
  Presentation as Play,
  Trash2,
  Upload,
} from "lucide-react";
import type { ReactNode } from "react";

import type { Attachment, FeedItem, User } from "../api/classrooms";
import { useReadOnly } from "../classroom/readOnly";
import { EQUATIONS, restoreField } from "../field/snapshot";
import { Markdown } from "../math/Markdown";
import { MathView } from "../math/MathView";
import { Button } from "../ui/Button";
import { Comments } from "./Comments";
import { formatDate, formatSize, kindLabel } from "./format";

function AttachmentRow({ attachment, onOpen }: { attachment: Attachment; onOpen: () => void }) {
  const pages = attachment.page_count;
  const readOnly = useReadOnly();
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border py-2 text-sm">
      <FileText size={16} aria-hidden="true" className="text-muted" />
      <span className="min-w-0 flex-1 truncate">{attachment.original_filename}</span>
      <span className="num text-xs text-muted">
        {pages !== null && `${pages} ${pages === 1 ? "página" : "páginas"}, `}
        {formatSize(attachment.size_bytes)}
      </span>
      <Button onClick={onOpen}>
        {readOnly ? (
          "Abrir"
        ) : (
          <>
            <Crop size={16} aria-hidden="true" />
            Abrir e recortar equação
          </>
        )}
      </Button>
    </li>
  );
}

interface Props {
  item: FeedItem;
  user: User;
  /** É o professor da turma. */
  canEdit: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Troca a foto ou o PDF. O que foi feito no Estúdio se corrige lá. */
  onCorrect: () => void;
  onUpload: () => void;
  onAsk: () => void;
  onOpenInStudio: () => void;
  onPresent: () => void;
  onOpenAttachment: (attachment: Attachment) => void;
}

export function ItemDetail(props: Props) {
  const { item, user, canEdit, onBack, onEdit, onDelete, onUpload, onAsk } = props;
  const { onCorrect, onOpenInStudio, onPresent, onOpenAttachment } = props;
  const isExercise = item.type === "EXERCISE";
  const body = isExercise ? item.statement_md : item.steps_md;
  const field = restoreField(isExercise ? item.default_params : item.params_json);
  const latex =
    (isExercise ? item.canonical_latex : item.equation_latex) ??
    (field && !isExercise ? EQUATIONS[field.model] : null);
  const isMine = item.author.id === user.id;
  const readOnly = useReadOnly();
  const canCorrect = isMine && !isExercise && !item.locked && !readOnly;
  const actions: ReactNode[] = [];
  if (isExercise || latex) {
    actions.push(
      <Button key="studio" variant="primary" onClick={onOpenInStudio}>
        <FlaskConical size={16} aria-hidden="true" />
        {isExercise && !readOnly
          ? "Resolver no Estúdio"
          : canCorrect
            ? "Corrigir no Estúdio"
            : "Abrir no Estúdio"}
      </Button>,
    );
  } else if (canCorrect) {
    actions.push(
      <Button key="correct" variant="primary" onClick={onCorrect}>
        <Pencil size={16} aria-hidden="true" />
        Corrigir
      </Button>,
    );
  }
  if (!isExercise && (latex || body || item.attachments.length > 0)) {
    actions.push(
      <Button key="present" onClick={onPresent}>
        <Play size={16} aria-hidden="true" />
        Apresentar
      </Button>,
    );
  }
  if (isExercise && !readOnly) {
    actions.push(
      <Button key="upload" onClick={onUpload}>
        <Upload size={16} aria-hidden="true" />
        Enviar foto ou PDF
      </Button>,
    );
    // O professor não tira dúvidas consigo mesmo.
    if (!canEdit) {
      actions.push(
        <Button key="ask" onClick={onAsk}>
          <CircleHelp size={16} aria-hidden="true" />
          Tirar dúvida
        </Button>,
      );
    }
    if (canEdit) {
      actions.push(
        <Button key="edit" onClick={onEdit}>
          <Pencil size={16} aria-hidden="true" />
          Editar
        </Button>,
      );
    }
  }
  if (canEdit || (isMine && !isExercise)) {
    actions.push(
      <Button key="delete" onClick={onDelete}>
        <Trash2 size={16} aria-hidden="true" />
        {isMine && !isExercise && item.sealed_until ? "Retirar entrega" : "Excluir"}
      </Button>,
    );
  }

  return (
    <article className="bg-surface">
      <header className="border-b border-border px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted lg:hidden"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Voltar ao mural
        </button>
        <h2 className="text-xl leading-snug font-semibold">{item.title}</h2>
        <p className="text-sm text-muted">
          {kindLabel(item)} de {item.author.name},{" "}
          <time dateTime={item.created_at} className="num text-xs">
            {formatDate(item.created_at)}
          </time>
          {!isExercise && item.edited_at && `, corrigida em ${formatDate(item.edited_at)}`}
          {!isExercise && item.visibility === "PRIVATE" && " (privado)"}
        </p>
        {isExercise && item.round && (
          <p className="mt-1 text-sm">
            {item.round.title}, {item.round.is_open ? "aberta até" : "encerrada em"}{" "}
            {formatDate(item.round.deadline)}
          </p>
        )}
        {!isExercise && item.sealed_until && (
          <p className="mt-1 flex items-center gap-1.5 text-sm">
            <Lock size={14} aria-hidden="true" className="text-accent" />
            Em sigilo: os colegas veem a partir de {formatDate(item.sealed_until)}
          </p>
        )}
        {actions.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
      </header>
      <div className="px-4 py-3">
        {latex && <MathView latex={latex} display />}
        {isExercise && item.model_hidden && (
          <p className="text-sm text-muted">
            {canEdit
              ? "Só você vê a equação: chegar a ela faz parte do problema."
              : "Chegar à equação faz parte do problema."}
          </p>
        )}
        {!isExercise && item.theory_md && (
          <div className="my-3 border-l-4 border-accent bg-surface-muted px-3 py-1">
            <h3 className="pt-1 text-sm font-medium">Teoria utilizada</h3>
            <Markdown source={item.theory_md} />
          </div>
        )}
        {body && <Markdown source={body} />}
        {item.attachments.length > 0 && (
          <ul aria-label="Anexos" className="mt-2 border-t border-border">
            {item.attachments.map((attachment) => (
              <AttachmentRow
                key={attachment.id}
                attachment={attachment}
                onOpen={() => onOpenAttachment(attachment)}
              />
            ))}
          </ul>
        )}
      </div>
      {!isExercise && (
        <Comments key={item.id} submissionId={item.id} user={user} moderates={canEdit} />
      )}
    </article>
  );
}
