import { deleteExercise, deleteSubmission, type Exercise } from "../api/classrooms";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { formatDate } from "./format";

interface SubmissionProps {
  submission: { id: string; title: string; exercise_id: string | null };
  /** Nome de quem enviou, se não é quem está excluindo. */
  author: string | null;
  /** Prazo da rodada, enquanto ela está aberta. */
  deadline: string | null;
  onClose: () => void;
  onDeleted: (message: string) => void;
}

export function DeleteSubmissionDialog(props: SubmissionProps) {
  const { submission, author, deadline, onClose, onDeleted } = props;
  const { id, title, exercise_id } = submission;
  const withdraws = author === null && deadline !== null;
  return (
    <ConfirmDialog
      title={withdraws ? "Retirar entrega" : "Excluir publicação"}
      action={withdraws ? "Retirar entrega" : "Excluir publicação"}
      onClose={onClose}
      onConfirm={async () => {
        await deleteSubmission(id);
        onDeleted(withdraws ? "Entrega retirada." : "Publicação excluída.");
      }}
    >
      <p>
        <strong className="font-medium">{title}</strong>
        {author && `, de ${author},`} some para todos, com o arquivo e os comentários. Não dá para
        desfazer.
      </p>
      {withdraws ? (
        <p>Você pode entregar outra solução até {formatDate(deadline)}.</p>
      ) : (
        exercise_id && <p>Se é a entrega de uma rodada, ela também sai de lá.</p>
      )}
    </ConfirmDialog>
  );
}

interface ExerciseProps {
  exercise: Exercise;
  onClose: () => void;
  onDeleted: (message: string) => void;
}

export function DeleteExerciseDialog({ exercise, onClose, onDeleted }: ExerciseProps) {
  return (
    <ConfirmDialog
      title="Excluir exercício"
      action="Excluir exercício"
      onClose={onClose}
      onConfirm={async () => {
        await deleteExercise(exercise.id);
        onDeleted("Exercício excluído.");
      }}
    >
      <p>
        <strong className="font-medium">{exercise.title}</strong> some do Mural
        {exercise.round && ` e de ${exercise.round.title}`}, com o enunciado e os anexos. Não dá
        para desfazer.
      </p>
      <p>
        As soluções já enviadas não são apagadas
        {exercise.round?.is_open
          ? ", mas ficam visíveis só a quem enviou e a você."
          : ": continuam no Mural."}
      </p>
    </ConfirmDialog>
  );
}
