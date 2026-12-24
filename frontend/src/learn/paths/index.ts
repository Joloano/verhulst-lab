import type { LessonPath } from "../types";
import { DECAY } from "./decay";
import { LOGISTIC } from "./logistic";
import { SPRING } from "./spring";

/** Percursos na ordem em que aparecem. O primeiro já começa com uma aula aberta à turma. */
export const PATHS: readonly LessonPath[] = [LOGISTIC, DECAY, SPRING];
