import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../../api/math";
import { compileExpression } from "../../engine/evaluator";
import { integrateRk4 } from "../../engine/integrators";
import { motionByRk4 } from "../../engine/secondOrder";
import { formatNumber } from "../../format";
import { PRESETS } from "../../lab/presets";
import { latexToSvg } from "../../math/latex";
import { checkEquation, checkNumber, parseNumber } from "../check";
import {
  averageThrows,
  checkDamper,
  checkEuler,
  checkHarvest,
  CRITICAL_HARVEST,
  DICE,
  eulerError,
  eulerTrajectory,
  expectedDice,
  FIT_LIMIT,
  harvestTrajectory,
  throwDice,
  wheelAfterBump,
  yeastError,
} from "../experiments";
import type { EquationStep, LessonPath, NumberStep, Step } from "../types";
import { PATHS } from ".";
import { CARBON, carbonAge, CESIUM, cesiumLeft, CHARCOAL, DECAY } from "./decay";
import { LAKE, lakeSolution, LOGISTIC, YEAST } from "./logistic";
import { DEVICE, massOf, motionOf, PERIOD, periodOf, SPRING, TRUCK, WHEEL } from "./spring";

const stepsOf = ({ lessons }: LessonPath): Step[] => lessons.flatMap(({ steps }) => steps);
const steps = PATHS.flatMap(stepsOf);
const finder = (path: LessonPath) => (id: string) => {
  const found = stepsOf(path).filter((step) => step.id === id);
  if (found.length !== 1) throw new Error(`${found.length} etapas ${id} em ${path.id}`);
  return found[0] as Step;
};
const answerOf = (path: LessonPath) => (id: string) => (finder(path)(id) as NumberStep).answer;
const rate = compileExpression("r * P * (1 - P / K)", "t", "P").bind({ r: LAKE.r, K: LAKE.K });

/** Como o servidor devolve o que o aluno escreveu. */
function parsed(
  rhs: string,
  type: ParsedEquation["equation_type"] = "ODE_1ST",
  dependent = "P",
): ParsedEquation {
  const { parameters } = compileExpression(rhs, "t", dependent, `${dependent}_dot`);
  return {
    equation_type: type,
    dependent_var: dependent,
    independent_var: "t",
    rhs_expression: rhs,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: parameters.map((name) => ({ name, default: 1, min: 0, max: 1, step: 1 })),
  };
}

describe("conteúdo das aulas", () => {
  it("tem identificadores únicos, aceitos pela API", () => {
    expect(new Set(PATHS.map(({ id }) => id)).size).toBe(PATHS.length);
    for (const { lessons } of PATHS) {
      lessons.forEach((lesson, i) => {
        expect(lesson.number).toBe(i + 1);
        const ids = lesson.steps.map((step) => step.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
      });
    }
  });

  it("dá retorno em toda alternativa e só uma é correta", () => {
    for (const step of steps) {
      if (step.kind !== "choice") continue;
      expect(step.options.filter((option) => option.correct)).toHaveLength(1);
      for (const option of step.options) expect(option.feedback.length).toBeGreaterThan(10);
    }
  });

  it("só usa fórmulas que o MathJax entende", () => {
    for (const lesson of PATHS.flatMap(({ lessons }) => lessons)) {
      const formulas = JSON.stringify(lesson).matchAll(/\$([^$]+)\$/g);
      for (const [, escaped = ""] of formulas) {
        const latex = JSON.parse(`"${escaped}"`) as string;
        expect(latexToSvg(latex), latex).not.toBeNull();
      }
    }
  });

  it("não põe fórmula nem negrito onde o texto sai como está", () => {
    for (const { name, title, invitation, overview, lessons } of PATHS) {
      const plain = [name, title, invitation, overview];
      for (const lesson of lessons) {
        const { goal, questions, watch } = lesson.teacher;
        plain.push(lesson.title, goal, ...questions, watch);
        for (const step of lesson.steps) {
          plain.push(step.title);
          if (step.kind === "experiment") plain.push(step.goal);
          if (step.kind === "open") plain.push(step.placeholder);
          if (step.kind === "number") plain.push(step.unit);
        }
      }
      for (const text of plain) expect(text).not.toMatch(/\$|\*\*|\\/);
    }
  });

  it("cita os modelos do Estúdio pelo nome que eles têm lá", () => {
    const cited = steps.flatMap(({ explain }) => {
      const found = /escolha o modelo (.+?), ponha/.exec(explain)?.[1];
      return found === undefined ? [] : [found];
    });
    expect(cited).toHaveLength(2);
    expect(PRESETS.map(({ name }) => name)).toEqual(expect.arrayContaining(cited));
  });

  it("nenhum erro previsto coincide com a resposta certa", () => {
    for (const step of steps) {
      if (step.kind === "number") {
        expect(checkNumber(step, step.answer).correct).toBe(true);
        for (const { value, feedback } of step.mistakes ?? []) {
          expect(checkNumber(step, value)).toEqual({ correct: false, feedback });
        }
      }
      if (step.kind === "equation") {
        const read = (rhs: string) => parsed(rhs, step.type, step.unknown);
        expect(checkEquation(step, read(step.expected)).correct).toBe(true);
        for (const { expression, feedback } of step.mistakes ?? []) {
          const verdict = checkEquation(step, read(expression));
          expect(verdict).toEqual({ correct: false, feedback });
        }
      }
    }
  });

  it("traz de volta toda previsão, na aula prometida", () => {
    for (const { lessons, prediction } of PATHS) {
      const drawn = lessons.flatMap((lesson) =>
        lesson.steps.flatMap((step) =>
          step.kind === "sketch"
            ? [{ lesson: lesson.number, step: step.id, in: step.comparedIn }]
            : [],
        ),
      );
      const compared = lessons.flatMap((lesson) =>
        lesson.steps.flatMap((step) =>
          step.kind === "compare" ? [{ ...step.source, in: lesson.number }] : [],
        ),
      );
      expect(drawn).toHaveLength(1);
      expect(compared).toEqual(drawn);
      // As formas prontas e o modelo cabem no gráfico em que se desenha.
      const { tMax, yMin, yMax } = prediction;
      for (const { label, f } of [...prediction.shapes, prediction.model]) {
        for (let i = 0; i <= 40; i += 1) {
          const y = f((i * tMax) / 40);
          expect(y >= yMin && y <= yMax, `${label} em ${i}`).toBe(true);
        }
      }
    }
  });
});

describe("a matemática das aulas da equação logística confere com o motor do sistema", () => {
  const answer = answerOf(LOGISTIC);

  it("aulas 1 a 4", () => {
    expect(answer("taxa-10")).toBe(LAKE.r * 10);
    expect(10 * Math.exp(LAKE.r * 20)).toBeCloseTo(220_265, -1);
    expect(answer("ritmo-50")).toBeCloseTo(rate(0, 50));
    expect(rate(0, answer("mais-rapido"))).toBeCloseTo((LAKE.r * LAKE.K) / 4);
    expect(rate(0, 49)).toBeLessThan(rate(0, 50));
    expect(rate(0, 51)).toBeLessThan(rate(0, 50));
    expect(rate(0, 120)).toBeLessThan(0);
    // Frações parciais em um ponto qualquer.
    expect(1 / (30 * (1 - 30 / 100))).toBeCloseTo(1 / 30 + answer("fracoes") / (100 - 30));
    expect(answer("constante")).toBe((LAKE.K - LAKE.P0) / LAKE.P0);
    expect(lakeSolution(answer("quando"))).toBeCloseTo(50, 8);
  });

  it("aula 5: o melhor ajuste citado é mesmo o melhor", () => {
    expect(yeastError(0.54, 665)).toBeLessThan(4);
    for (const [r, K] of [
      [0.5, 665],
      [0.58, 665],
      [0.54, 630],
      [0.54, 700],
    ] as const) {
      expect(yeastError(r, K)).toBeGreaterThan(FIT_LIMIT);
    }
    const increases = YEAST.slice(1).map((y, i) => y - (YEAST[i] ?? 0));
    expect(increases.indexOf(Math.max(...increases))).toBe(7); // de 257,3 a 350,7
  });

  it("aula 6: cota limite, equilíbrios e limiar", () => {
    expect(harvestTrajectory(CRITICAL_HARVEST).collapsed).toBe(false);
    expect(harvestTrajectory(CRITICAL_HARVEST + 0.5).collapsed).toBe(true);
    expect(checkHarvest(12.5).correct).toBe(true);
    expect(checkHarvest(12).correct).toBe(false);
    expect(rate(0, answer("novo-equilibrio")) - 8).toBeCloseTo(0);
    expect(rate(0, 20) - 8).toBeCloseTo(0);
    expect(rate(0, 15) - 8).toBeCloseTo(-1.625);
    expect(harvestTrajectory(8).y.at(-1)).toBeCloseTo(80, 3);
  });

  it("aula 7: Euler, seu erro e a oscilação", () => {
    expect(eulerTrajectory(1).y[1]).toBeCloseTo(answer("um-passo"));
    expect(lakeSolution(1)).toBeCloseTo(15.48, 2);
    const ratio = eulerError(0.2) / eulerError(0.1);
    expect(ratio).toBeGreaterThan(1.8);
    expect(ratio).toBeLessThan(2.2);
    const settles = (dt: number) => Math.abs((eulerTrajectory(dt).y.at(-1) ?? 0) - 100) < 5;
    expect(settles(3)).toBe(true);
    expect(settles(4.5)).toBe(false);
    expect(checkEuler(4).correct).toBe(false);
    expect(checkEuler(4.5).correct).toBe(true);
  });
});

describe("conferência das respostas", () => {
  it("lê números como se escreve no Brasil", () => {
    expect(["12,5", " 12.5 ", "25/2", "−3"].map(parseNumber)).toEqual([12.5, 12.5, 12.5, -3]);
    expect(["", "doze", "1/0", "1/2/3", "1e5"].map(parseNumber)).toEqual(Array(5).fill(null));
  });

  it("aceita formas equivalentes da equação", () => {
    const step = finder(LOGISTIC)("logistica") as EquationStep;
    for (const rhs of ["r * P - r * P^2 / K", "r / K * P * (K - P)"]) {
      expect(checkEquation(step, parsed(rhs)).correct, rhs).toBe(true);
    }
  });

  it("mostra um caso concreto quando o erro não é previsto", () => {
    const step = finder(LOGISTIC)("logistica") as EquationStep;
    expect(checkEquation(step, parsed("r * P * (1 + P / K)")).feedback).toContain("$P=10$");
    expect(checkEquation(step, parsed("a * P")).feedback).toContain("$a$");
    expect(checkEquation(step, parsed("r * t", "EXPLICIT_FN")).feedback).toContain("$dP/dt$");
  });

  it("fala da função e da ordem de cada problema", () => {
    const decay = finder(DECAY)("equacao") as EquationStep;
    expect(checkEquation(decay, parsed("-k * N / 2", "ODE_1ST", "N")).feedback).toBe(
      "Teste em $N=10$: a sua dá -0,115, e deveria dar -0,23.",
    );
    expect(checkEquation(decay, parsed("-r * P")).feedback).toBe(
      "Use $N$ para o que muda com o tempo.",
    );
    expect(checkEquation(decay, parsed("-r * N", "ODE_1ST", "N")).feedback).toBe(
      "Não sei o que é $r$ neste problema. Use $N$ e $k$.",
    );
    const solution = finder(DECAY)("solucao") as EquationStep;
    // Quem escreve com a quantidade inicial em letra também acertou.
    expect(checkEquation(solution, parsed("N_0 * exp(-k * t)", "EXPLICIT_FN", "N")).correct).toBe(
      true,
    );
    expect(checkEquation(solution, parsed("-k * N", "ODE_1ST", "N")).feedback).toContain("$N(t)=$");

    const spring = finder(SPRING)("equacao") as EquationStep;
    expect(checkEquation(spring, parsed("-(k / m) * x", "ODE_2ND", "x")).correct).toBe(true);
    expect(checkEquation(spring, parsed("-k * x", "ODE_1ST", "x")).feedback).toContain("$x''$");
    const damped = finder(SPRING)("novo-termo") as EquationStep;
    // Só a velocidade denuncia este erro: parada, a roda não o mostra.
    const twice = parsed("(-k * x - 2 * b * x_dot) / m", "ODE_2ND", "x");
    expect(checkEquation(damped, twice).feedback).toBe(
      "Teste em $x=0{,}1$ e $x'=1$: a sua dá -20, e deveria dar -15.",
    );
  });

  it("aponta o sinal trocado, mesmo em uma resposta arredondada", () => {
    const step = finder(DECAY)("meia-vida") as NumberStep;
    expect(checkNumber(step, -30.1).feedback).toBe("Confira o sinal.");
  });
});

describe("a matemática das aulas de decaimento", () => {
  const answer = answerOf(DECAY);
  const halfLife = answer("meia-vida");

  it("aula 1: ritmos e o jogo de dados", () => {
    expect(answer("ritmo-100")).toBeCloseTo(CESIUM.k * 100);
    expect(answer("ritmo-50")).toBeCloseTo(CESIUM.k * 50);
    expect(Math.round(100 / 2.3)).toBe(43);
    // Um gerador fixo, no lugar do acaso: muitas partidas dão a regra que a aula enuncia.
    let seed = 1;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const games = Array.from({ length: 400 }, () => {
      const left: number[] = [DICE.count];
      while ((left.at(-1) ?? 0) >= DICE.goal) left.push(throwDice(left.at(-1) ?? 0, random));
      return left;
    });
    const average = averageThrows(games);
    average.forEach((left, throws) =>
      expect(Math.abs(left - expectedDice(throws))).toBeLessThan(1),
    );
    const long = games.filter((left) => left.length - 1 > 12);
    expect(long.length / games.length).toBeLessThan(0.05);
  });

  it("a média da turma vai até onde todos chegaram", () => {
    expect(
      averageThrows([
        [100, 80, 60],
        [100, 90],
      ]),
    ).toEqual([100, 85]);
    expect(averageThrows([])).toEqual([]);
  });

  it("aula 2: solução, meia-vida e o que resta em 300 anos", () => {
    const { t, y } = integrateRk4({
      f: (_t, N) => -CESIUM.k * N,
      y0: answer("constante"),
      dt: 0.01,
      tMax: 60,
    });
    const at = (time: number) => y[t.findIndex((now) => now >= time - 1e-9)] ?? NaN;
    expect(at(halfLife)).toBeCloseTo(50, 1);
    expect(at(60)).toBeCloseTo(cesiumLeft(60), 6);
    expect(Math.abs(halfLife - 30)).toBeLessThan(0.3);
    expect(cesiumLeft(2 * halfLife)).toBeCloseTo(25);
    // Pela fórmula ou pelas dez meias-vidas, a resposta é aceita.
    const step = finder(DECAY)("trezentos-anos") as NumberStep;
    for (const left of [cesiumLeft(300), 100 / 1024]) {
      expect(checkNumber(step, left).correct, String(left)).toBe(true);
    }
  });

  it("aula 3: idade, margem e limite do carbono-14", () => {
    expect(answer("k-carbono")).toBeCloseTo(0.121, 3);
    expect(answer("idade")).toBeCloseTo(3.95, 2);
    expect(answer("idade")).toBeLessThan(CARBON.halfLife);
    expect(Math.exp(-CARBON.k * answer("idade"))).toBeCloseTo(CHARCOAL);
    // Com o k arredondado que a aula dá, a resposta ainda é aceita.
    const step = finder(DECAY)("idade") as NumberStep;
    expect(checkNumber(step, -Math.log(CHARCOAL) / 0.121).correct).toBe(true);
    expect(answer("margem")).toBeGreaterThan(130);
    expect(answer("margem")).toBeLessThan(136);
    expect((carbonAge(CHARCOAL) - carbonAge(CHARCOAL + 0.01)) * 1000).toBeCloseTo(132, 0);
    expect(66e6 / 5730).toBeGreaterThan(11_000);
    expect(100 * 0.5 ** (50 / CARBON.halfLife)).toBeCloseTo(0.24, 2);
  });
});

describe("a matemática das aulas de massa e mola", () => {
  const answer = answerOf(SPRING);

  it("aula 1: força, aceleração e a passagem pelo descanso", () => {
    expect(answer("forca")).toBeCloseTo(DEVICE.k * DEVICE.pull);
    expect(answer("forca") / 9.8).toBeCloseTo(6, 0);
    expect(answer("aceleracao")).toBeCloseTo((-DEVICE.k * DEVICE.pull) / DEVICE.mass);
    const { y, v } = motionByRk4({
      f: (_t, x) => (-DEVICE.k * x) / DEVICE.mass,
      y0: 10,
      v0: 0,
      dt: 0.001,
      tMax: 1,
    });
    // A primeira vez que chega ao descanso é também quando a velocidade é a maior.
    const rest = y.findIndex((x) => x <= 0);
    const fastest = v.indexOf(Math.min(...v));
    expect(Math.abs(rest - fastest)).toBeLessThanOrEqual(1);
  });

  it("aula 2: solução, período e massa", () => {
    const motion = motionOf(DEVICE, 10);
    const w = Math.sqrt(DEVICE.k / DEVICE.mass);
    for (const time of [0, 0.4, 1.1, 2.9]) {
      expect(motion.solution(time)).toBeCloseTo(10 * Math.cos(w * time));
    }
    expect(motion.period).toBeCloseTo(periodOf(DEVICE));
    expect(periodOf(DEVICE)).toBeCloseTo(PERIOD, 2);
    expect(answer("massa")).toBeCloseTo(DEVICE.mass, 0);
    expect(massOf(DEVICE.k, periodOf(DEVICE))).toBeCloseTo(DEVICE.mass);
    // Puxar mais longe não muda o tempo do vaivém.
    expect(motionOf(DEVICE, 20).period).toBeCloseTo(motion.period ?? NaN);
  });

  it("aula 3: só o amortecimento crítico volta logo sem passar do ponto", () => {
    for (let damping = 0; damping <= 12_000; damping += 500) {
      const { overshoot } = wheelAfterBump(damping);
      expect(checkDamper(damping).correct).toBe(damping === 6000);
      // O texto abaixo do gráfico não pode dizer que passa 0 cm.
      if (damping < 6000)
        expect(Number(formatNumber(overshoot).replace(",", "."))).toBeGreaterThan(0);
      else expect(overshoot).toBe(0);
    }
    expect(answer("caminhao")).toBe(24_000);
    const { settled } = wheelAfterBump(6000);
    expect(settled).toBeCloseTo(0.47, 2);
    expect(wheelAfterBump(12_000).settled).toBeCloseTo(1.15, 2);
    expect(wheelAfterBump(0).settled).toBeNull();
    // As raízes citadas são as da equação característica com o dobro do crítico.
    const { mass, k } = WHEEL;
    const spread = Math.sqrt(12_000 ** 2 - 4 * mass * k) / (2 * mass);
    const middle = -12_000 / (2 * mass);
    expect([middle + spread, middle - spread].map((r) => r.toFixed(1))).toEqual(["-2.7", "-37.3"]);
    expect(TRUCK.k * TRUCK.mass).toBe(12_000 ** 2);
  });
});
