import type { Role } from "../api/classrooms";

/** Como cada perfil se identifica. O formato final é conferido pelo servidor. */
export const REGISTRATION: Record<Role, { label: string; hint: string; numeric: boolean }> = {
  PROFESSOR: { label: "SIAPE", hint: "7 dígitos, sem pontos.", numeric: true },
  STUDENT: { label: "Matrícula", hint: "Como aparece no seu comprovante.", numeric: false },
};
