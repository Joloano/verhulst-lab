import type { NoticeKind, Role, User } from "./classrooms";
import { request, sendJson } from "./client";
import { session, type Tokens } from "./session";

/** `login` é o SIAPE, a matrícula ou o e-mail. */
export const login = (body: { login: string; password: string }) =>
  sendJson<Tokens>("/auth/login", body);

export interface AccountData {
  name: string;
  registration: string;
  email: string;
}

export interface Registration extends AccountData {
  password: string;
  role: Role;
  /** Código que a escola entrega aos professores, quando exigido. */
  professor_code: string;
}

export const fetchSignupRules = () => request<{ professor_code_required: boolean }>("/auth/signup");
export const register = (body: Registration) => sendJson<Tokens>("/auth/register", body);
/** Se este sistema envia e-mails, usados na recuperação de senha e nos avisos. */
export const fetchEmailRules = () => request<{ available: boolean }>("/auth/password-reset");
export const requestPasswordReset = (login: string) =>
  sendJson<null>("/auth/password-reset", { login });
export const confirmPasswordReset = (token: string, new_password: string) =>
  sendJson<void>("/auth/password-reset/confirm", { token, new_password });

/** Quem clica em Sair não pode ficar preso a uma rede parada. */
const SIGN_OUT_WAIT_MS = 5_000;
const unfinished = new Set<() => Promise<unknown>>();

/** Registra uma gravação que precisa terminar antes da sessão. Devolve a função que a retira. */
export function beforeSignOut(task: () => Promise<unknown>): () => void {
  unfinished.add(task);
  return () => void unfinished.delete(task);
}

/** Encerra a sessão no servidor; sem rede, ao menos esquece o acesso neste navegador. */
export async function signOut(): Promise<void> {
  await Promise.race([
    Promise.allSettled([...unfinished].map((task) => task())),
    new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
  ]);
  const signal = AbortSignal.timeout(SIGN_OUT_WAIT_MS);
  await request<void>("/auth/logout", { method: "POST", signal }).catch(() => undefined);
  session.set(null);
}

export const fetchMe = () => request<User>("/auth/me");
export const updateAccount = (body: AccountData & { current_password: string }) =>
  sendJson<User>("/auth/me", body, "PATCH");
export const chooseNotices = (muted: NoticeKind[]) =>
  sendJson<User>("/auth/me/notices", { muted }, "PUT");
export const changePassword = (body: { current_password: string; new_password: string }) =>
  sendJson<Tokens>("/auth/me/password", body);
export const deleteAccount = (current_password: string) =>
  sendJson<void>("/auth/me/delete", { current_password });

export interface Student {
  id: string;
  name: string;
  registration: string | null;
  email: string | null;
  /** Conta criada por este professor, que por isso pode alterá-la. */
  managed: boolean;
  must_change_password: boolean;
}

const path = (classroomId: string, studentId = "") =>
  `/classrooms/${classroomId}/students${studentId && `/${studentId}`}`;

export const listStudents = (classroomId: string) => request<Student[]>(path(classroomId));
export const createStudent = (classroomId: string, body: AccountData) =>
  sendJson<{ student: Student; temporary_password: string }>(path(classroomId), body);
export const updateStudent = (classroomId: string, id: string, body: AccountData) =>
  sendJson<Student>(path(classroomId, id), body, "PATCH");
export const resetStudentPassword = (classroomId: string, id: string) =>
  request<{ temporary_password: string }>(`${path(classroomId, id)}/reset-password`, {
    method: "POST",
  });
export const removeStudent = (classroomId: string, id: string) =>
  request<{ account_deleted: boolean }>(path(classroomId, id), { method: "DELETE" });
