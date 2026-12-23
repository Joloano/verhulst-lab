import { describe, expect, it } from "vitest";

import { directionField } from "./directionField";
import { compileExpression, ExpressionError } from "./evaluator";
import {
  errorMetrics,
  integrateEuler,
  integrateRk4,
  logisticSolution,
  sampleFunction,
} from "./integrators";
import { analyzePhase, constantSolutions } from "./phase";

const LOGISTIC = "r * P * (1 - P / K)";
const PARAMS = { r: 0.5, K: 100 };
const logistic = compileExpression(LOGISTIC, "t", "P").bind(PARAMS);
const evaluate = (source: string, x = 0, y = 0) => compileExpression(source, "x", "y").bind({})(x, y);

describe("evaluator", () => {
  it.each([
    ["2 + 3 * 4", 14],
    ["2^3^2", 512],
    ["-2^2", -4],
    ["2^-1", 0.5],
    ["8 / 4 / 2", 1],
    ["1 - 2 - 3", -4],
    ["2 * -3", -6],
    ["ln(e) + log(100) + sqrt(16) + abs(-2)", 9],
    ["sin(pi / 2) + cos(0) + tan(0) + exp(0)", 3],
  ])("avalia %s", (source, expected) => {
    expect(evaluate(source)).toBeCloseTo(expected, 12);
  });

  it("separa parâmetros das variáveis", () => {
    const compiled = compileExpression("r * (1 + a * sin(w * t)) * P * (1 - P / K)", "t", "P");
    expect(compiled.parameters).toEqual(["r", "a", "w", "K"]);
    expect(() => compiled.bind({ r: 1 })).toThrow(ExpressionError);
  });

  it("mantém binds independentes", () => {
    const compiled = compileExpression("r * y", "x", "y");
    const one = compiled.bind({ r: 1 });
    const two = compiled.bind({ r: 2 });
    expect([one(0, 3), two(0, 3), one(0, 3)]).toEqual([3, 6, 3]);
  });

  it.each([
    "constructor(1)",
    "x.constructor",
    "eval(1)",
    "x[0]",
    "'a'",
    "x; y",
    "(x",
    "x y",
    "sin",
    "",
    "(".repeat(200),
  ])("rejeita %s", (source) => {
    expect(() => compileExpression(source, "x", "y")).toThrow(ExpressionError);
  });

  it("não lê propriedades herdadas como parâmetro", () => {
    expect(() => compileExpression("toString", "x", "y").bind({})).toThrow(ExpressionError);
  });
});

describe("integradores", () => {
  const problem = { f: logistic, y0: 10, dt: 0.1, tMax: 20 };
  const exact = logisticSolution(0.5, 100, 10);

  it("RK4 fica abaixo de 1e-4 de erro e Euler erra mais", () => {
    const rk4 = integrateRk4(problem);
    const euler = integrateEuler(problem);
    expect(rk4.y[0]).toBe(10);
    expect(rk4.t).toHaveLength(201);
    expect(rk4.t.at(-1)).toBeCloseTo(20, 10);
    const rk4Error = errorMetrics(rk4, exact);
    const eulerError = errorMetrics(euler, exact);
    expect(rk4Error?.max).toBeLessThan(1e-4);
    expect(eulerError?.max).toBeGreaterThan(rk4Error?.max ?? Infinity);
    expect(eulerError?.rmse).toBeLessThan(eulerError?.max ?? 0);
  });

  it("confirma a ordem de convergência ao dividir dt por 2", () => {
    const ratio = (integrate: typeof integrateRk4) =>
      (errorMetrics(integrate({ ...problem, dt: 0.5 }), exact)?.max ?? 0) /
      (errorMetrics(integrate({ ...problem, dt: 0.25 }), exact)?.max ?? 1);
    expect(ratio(integrateEuler)).toBeGreaterThan(1.7);
    expect(ratio(integrateEuler)).toBeLessThan(2.4);
    expect(ratio(integrateRk4)).toBeGreaterThan(12);
    expect(ratio(integrateRk4)).toBeLessThan(20);
  });

  it("Euler oscila em torno de K com dt = 4.5; RK4 com passo menor é estável", () => {
    const euler = integrateEuler({ ...problem, dt: 4.5, tMax: 180 });
    const tail = euler.y.slice(-10);
    const crossings = tail.slice(1).filter((y, i) => (y - 100) * ((tail[i] ?? 0) - 100) < 0);
    expect(crossings).toHaveLength(9);
    expect(Math.max(...tail) - Math.min(...tail)).toBeGreaterThan(10);
    expect(integrateRk4({ ...problem, tMax: 180 }).y.at(-1)).toBeCloseTo(100, 6);
  });

  it("interrompe com DIVERGED e preserva os pontos válidos", () => {
    const result = integrateRk4({ f: (_t, y) => y * y, y0: 1, dt: 0.01, tMax: 5 });
    expect(result.status).toBe("DIVERGED");
    expect(result.t.length).toBeGreaterThan(50);
    expect(result.y.every((y) => Math.abs(y) <= 1e9)).toBe(true);
    expect(integrateEuler({ f: () => NaN, y0: 1, dt: 1, tMax: 5 }).y).toEqual([1]);
  });

  it("recusa passos inválidos ou numerosos demais", () => {
    expect(() => integrateRk4({ ...problem, dt: 0 })).toThrow(RangeError);
    expect(() => integrateRk4({ ...problem, dt: 1e-9 })).toThrow(RangeError);
  });

  it("a forma fechada do backend coincide com a solução de referência", () => {
    const source = "K / (1 + ((K - P0) / P0) * exp(-r * t))";
    const closed = compileExpression(source, "t", "P").bind({ ...PARAMS, P0: 10 });
    const sampled = sampleFunction((t) => closed(t, 0), problem);
    expect(errorMetrics(sampled, exact)?.max).toBeLessThan(1e-10);
  });
});

describe("linha de fase", () => {
  it("classifica os equilíbrios e a inflexão da logística", () => {
    const { equilibria, inflections } = analyzePhase((y) => logistic(0, y), -20, 130);
    expect(equilibria.map((e) => e.stability)).toEqual(["UNSTABLE", "STABLE"]);
    expect(equilibria[0]?.y).toBeCloseTo(0, 4);
    expect(equilibria[1]?.y).toBeCloseTo(100, 4);
    expect(inflections).toHaveLength(1);
    expect(inflections[0]?.y).toBeCloseTo(50, 3);
    expect(inflections[0]?.rate).toBeCloseTo(12.5, 6);
  });

  it.each([
    [8, ["UNSTABLE", "STABLE"]],
    [12.5, ["SEMI_STABLE"]],
    [15, []],
  ])("mostra a bifurcação sela-nó com colheita h = %s", (h, expected) => {
    const { equilibria } = analyzePhase((y) => logistic(0, y) - h, 0, 130);
    expect(equilibria.map((e) => e.stability)).toEqual(expected);
  });

  it("encontra P = 0 no modelo de Gompertz, onde ln(K / P) é indefinido", () => {
    const f = compileExpression("r * P * ln(K / P)", "t", "P").bind(PARAMS);
    const { equilibria } = analyzePhase((y) => f(0, y), 0, 130);
    expect(equilibria.map((e) => e.stability)).toEqual(["UNSTABLE", "STABLE"]);
  });

  it("não confunde polo com equilíbrio", () => {
    expect(analyzePhase((y) => 1 / (y - 1.003), 0, 2).equilibria).toEqual([]);
  });
});

describe("campo de direções", () => {
  const bounds = { tMin: 0, tMax: 20, yMin: 0, yMax: 100 };

  it("gera segmentos de mesmo comprimento relativo na grade padrão", () => {
    const field = directionField(logistic, bounds);
    expect(field).toHaveLength(18 * 14);
    const lengths = field.map((s) => Math.hypot(s.dt / 20, s.dy / 100));
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(1e-12);
    for (const s of field) expect(s.dy / s.dt).toBeCloseTo(s.slope, 8);
  });

  it("omite pontos sem inclinação definida", () => {
    expect(directionField(() => NaN, bounds)).toEqual([]);
  });
});

describe("modelos sazonais", () => {
  const [r, K, w] = [0.5, 100, 2];
  const capacity = compileExpression("r * P * (1 - P / (K * (1 + a * sin(w * t))))", "t", "P");
  const rate = compileExpression("r * (1 + a * sin(w * t)) * P * (1 - P / K)", "t", "P");
  const period = (2 * Math.PI) / w;
  const steps = 400;

  /** Último período, depois de o transitório e^(-rt) desaparecer. */
  function regime(a: number, y0 = 10) {
    const problem = { f: capacity.bind({ r, K, a, w }), y0, dt: period / steps, tMax: 25 * period };
    const { t, y } = integrateRk4(problem);
    return { t: t.slice(-steps), y: y.slice(-steps) };
  }
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

  it("com capacidade sazonal, P cruza K duas vezes por período", () => {
    const { y } = regime(0.3);
    const crossings = y.filter((v, i) => (v - K) * ((y[i - 1] ?? v) - K) < 0);
    expect(crossings).toHaveLength(2);
  });

  it("o regime periódico não depende de P0", () => {
    const low = regime(0.3, 1);
    regime(0.3, 300).y.forEach((v, i) => expect(v).toBeCloseTo(low.y[i] ?? NaN, 5));
  });

  it.each([0.1, 0.5, 0.9])("a média harmônica é K * sqrt(1 - a^2) para a = %s", (a) => {
    // u = 1/P satisfaz u' = -r u + r/K(t); a média de u' em um período é zero.
    const harmonic = 1 / mean(regime(a).y.map((v) => 1 / v));
    expect(harmonic).toBeCloseTo(K * Math.sqrt(1 - a * a), 4);
  });

  it("para a pequeno, a amplitude e o atraso são os da resposta linear", () => {
    const a = 0.001;
    const { t, y } = regime(a);
    const sine = 2 * mean(y.map((v, i) => v * Math.sin(w * (t[i] ?? 0))));
    const cosine = 2 * mean(y.map((v, i) => v * Math.cos(w * (t[i] ?? 0))));
    expect(Math.hypot(sine, cosine)).toBeCloseTo((a * K * r) / Math.hypot(r, w), 5);
    expect(Math.atan2(-cosine, sine)).toBeCloseTo(Math.atan(w / r), 3);
  });

  it("só a taxa sazonal preserva P = K como equilíbrio", () => {
    const values = { r, K, a: 0.3, w };
    const kept = constantSolutions(rate.bind(values), 0, 130);
    expect(kept).toHaveLength(2);
    expect(kept[1]).toBeCloseTo(K, 4);
    expect(constantSolutions(capacity.bind(values), 0, 130)).toEqual([0]);
  });

  it("com taxa sazonal, P sobe até K sem cruzá-lo e segue a solução exata", () => {
    const a = 0.9;
    const trajectory = integrateRk4({ f: rate.bind({ r, K, a, w }), y0: 10, dt: 0.05, tMax: 40 });
    expect(trajectory.y.every((v, i) => i === 0 || v >= (trajectory.y[i - 1] ?? 0))).toBe(true);
    expect(Math.max(...trajectory.y)).toBeLessThanOrEqual(K);
    const exact = (t: number) =>
      K / (1 + 9 * Math.exp(-r * (t + (a * (1 - Math.cos(w * t))) / w)));
    expect(errorMetrics(trajectory, exact)?.max).toBeLessThan(1e-4);
  });
});
