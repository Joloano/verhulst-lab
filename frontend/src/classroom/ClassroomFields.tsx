import type { Classroom } from "../api/classrooms";
import { Field, inputClass } from "../ui/form";

/** Nome e descrição, ao criar a turma e ao editar. */
export function ClassroomFields({ classroom }: { classroom?: Classroom }) {
  return (
    <>
      <Field label="Nome da turma">
        <input
          name="title"
          required
          maxLength={160}
          defaultValue={classroom?.title}
          className={inputClass}
        />
      </Field>
      <Field label="Descrição (opcional)">
        <textarea
          name="description"
          rows={3}
          defaultValue={classroom?.description}
          className={inputClass}
        />
      </Field>
    </>
  );
}

export function readFields(form: HTMLFormElement) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "");
  return { title: text("title"), description: text("description") };
}
