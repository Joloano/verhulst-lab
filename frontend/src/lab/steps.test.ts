import { describe, expect, it } from "vitest";

import type { ParsedEquality, ParsedEquation, StepTerm } from "../api/math";
import { evaluateAttempt } from "./attempt";
import { regionOf, simulate } from "./simulation";
import table from "./steps.fixture.json";

/** O que o servidor devolve; o teste do parser, no backend, confere que é isto mesmo. */
type Shown = Pick<ParsedEquation, "dependent_var" | "independent_var" | "rhs_expression"> & {
  equation_type: string;
};
const full = (shown: Shown) =>
  ({
    ...shown,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: [],
  }) as ParsedEquation;

interface Group {
  model: string;
  equation: Shown;
  values: Record<string, number>;
  y0: number;
  v0?: number;
  tMax: number;
  steps: {
    latex: string;
    status: string;
    title: string;
    read: string | { equation?: Shown; relation?: ParsedEquality["relation"] }[];
  }[];
}
const groups = table as unknown as Group[];
const { raw } = String;

function judge(
  { equation, values, y0, v0 = 0, tMax }: Omit<Group, "steps" | "model">,
  written: ParsedEquality[],
) {
  const model = full(equation);
  const inputs = { values, y0, v0, dt: tMax / 200, tMax };
  const result = simulate(model, inputs);
  if (!result.ok || result.data.kind === "explicit") throw new Error("simulação falhou");
  return evaluateAttempt(model, written, inputs, ...regionOf(result.data));
}

describe.each(groups)("passos de $model", ({ steps, ...problem }) => {
  // O que o servidor não lê aparece com a explicação dele.
  const readable = steps.flatMap(({ read, ...step }) =>
    typeof read === "string"
      ? []
      : [
          {
            ...step,
            written: read.map(({ equation, relation = null }) => ({
              equation: equation ? full(equation) : null,
              relation,
            })),
          },
        ],
  );

  it.each(readable)("$latex", ({ written, status, title }) => {
    expect(judge(problem, written)).toMatchObject({ status, title });
  });
});

const value = (expression: string): StepTerm => ({ kind: "value", expression, variable: null });
const plain = (left: string, right: string): ParsedEquality[] => [
  { equation: null, relation: { left: [value(left)], right: [value(right)] } },
];
const [logistic] = groups as [Group];
const decay = (k: number, tMax: number) => ({
  equation: {
    equation_type: "ODE_1ST",
    dependent_var: "N",
    independent_var: "t",
    rhs_expression: "-k * N",
  },
  values: { k },
  y0: 100,
  tMax,
});
const detailOf = (latex: string) => {
  const step = logistic.steps.find((other) => other.latex === latex);
  if (!step || typeof step.read === "string") throw new Error("passo fora da tabela");
  return judge(
    logistic,
    step.read.map(({ relation = null }) => ({ equation: null, relation })),
  ).detail;
};

describe("explicações", () => {
  it("diz onde a conta e o modelo se separam", () => {
    expect(detailOf(String.raw`\ln\left(\frac{K-P}{P}\right)=rt+C`)).toMatch(
      /^Em t = 10 e P = [\d,]+, seguindo .* o lado esquerdo varia -0,5 por unidade de t, e o direito, 0,5\.$/,
    );
    expect(detailOf(String.raw`\int\frac{1}{K-P}dP=\ln|K-P|+C`)).toMatch(
      /^Em P = [\d,]+, a derivada do seu resultado é -[\d,]+, e dentro da integral há [\d,]+\.$/,
    );
    expect(detailOf(String.raw`\int\left(\frac{1}{P}-\frac{1}{K-P}\right)dP=\int r\,dt`)).toMatch(
      /esta conta dá dP\/dt = -[\d,]+, e a equação pede [\d,]+\.$/,
    );
  });

  it("sem letra livre, compara na solução do gráfico", () => {
    const { status, detail } = judge(logistic, plain("P * (1 + 9 * e^(-2 * r * t))", "K"));
    expect(status).toBe("wrong");
    expect(detail).toMatch(
      /^Na solução que parte de P\(0\) = 10, em t = [\d,]+, P vale [\d,]+\. Ali, o/,
    );
  });

  it("pede a constante que falta, com a condição inicial", () => {
    expect(detailOf(String.raw`\frac{P}{K-P}=Ae^{rt}`)).toContain(
      "Falta encontrar A usando P(0) = 10.",
    );
    expect(detailOf(String.raw`\frac{P}{K-P}=e^{rt}`)).toContain(
      "em t = 0, o esquerdo vale 0,11111, e o direito, 1.",
    );
  });

  it("lembra a constante de integração só a quem a esqueceu", () => {
    expect(detailOf(String.raw`\int\frac{1}{P}dP=\ln P`)).toContain(
      "Lembre da constante de integração",
    );
    expect(detailOf(String.raw`\int r\,dt=rt+C`)).not.toContain("Lembre");
  });

  it("reconhece quem integrou tratando a função como constante", () => {
    const stuck = judge(decay(0.2, 20), [
      {
        equation: null,
        relation: {
          left: [{ kind: "integral", expression: "-k * N", variable: "t" }],
          right: [value("-k * N * t + C")],
        },
      },
    ]);
    expect(stuck.detail).toContain("N muda com t: separe as variáveis antes de integrar.");
  });
});

it("em um sistema, só a relação entre as funções conta como solução", () => {
  const system = groups.find(({ model }) => model.includes("kxy"));
  if (!system) throw new Error("sistema fora da tabela");
  const isOrbit = (latex: string) => {
    const step = system.steps.find((other) => other.latex === latex);
    if (!step || typeof step.read === "string") throw new Error("passo fora da tabela");
    const found = judge(
      system,
      step.read.map(({ relation = null }) => ({ equation: null, relation })),
    );
    expect(found.status).toBe("correct");
    return found.isOrbit ?? false;
  };
  expect(isOrbit(raw`a\ln y-by=kx-c\ln x+C`)).toBe(true);
  expect(isOrbit(raw`a\ln y-by+c\ln x-kx=a\ln y_0-by_0+c\ln x_0-kx_0`)).toBe(true);
  // Outra forma da equação, e não o que se obtém ao resolvê-la.
  expect(isOrbit(raw`\frac{d}{dt}\left(\ln x\right)=a-by`)).toBe(false);
  expect(isOrbit(raw`\frac{dx}{dt}=x(a-by)`)).toBe(false);
  expect(isOrbit(raw`x(a-by)=0`)).toBe(false);
});

describe("escalas", () => {
  // De um circuito rápido ao decaimento do urânio, com t em anos.
  it.each([
    [3e5, 2e-5],
    [0.2, 20],
    [1.2e-4, 3e4],
    [1.55e-10, 2e10],
  ])("confere com k = %s", (k, tMax) => {
    const problem = decay(k, tMax);
    const status = (written: ParsedEquality[]) => judge(problem, written).status;
    const solution = (rhs: string) =>
      status([
        {
          equation: full({
            ...problem.equation,
            equation_type: "EXPLICIT_FN",
            rhs_expression: rhs,
          }),
          relation: null,
        },
      ]);
    expect(solution("100 * e^(-k * t)")).toBe("correct");
    expect(["100 * e^(-3 * k * t)", "100 * e^(k * t)", "100"].map(solution)).toEqual([
      "wrong",
      "wrong",
      "wrong",
    ]);
    expect(status(plain("ln(N)", "-k * t + C"))).toBe("correct");
    expect(status(plain("ln(N)", "-3 * k * t + C"))).toBe("wrong");
    expect(status(plain("N * e^(k * t)", "C"))).toBe("correct");
    expect(status(plain("N * e^(-k * t)", "C"))).toBe("wrong");
  });

  it("confere uma oscilação rápida em um gráfico longo", () => {
    const model = {
      equation_type: "ODE_2ND",
      dependent_var: "x",
      independent_var: "t",
      rhs_expression: "-w^2 * x",
    };
    const problem = { equation: model, values: { w: 50 }, y0: 1, tMax: 100 };
    const status = (rhs: string) =>
      judge(problem, [
        {
          equation: full({ ...model, equation_type: "EXPLICIT_FN", rhs_expression: rhs }),
          relation: null,
        },
      ]).status;
    expect(status("cos(w * t)")).toBe("correct");
    expect(status("cos(w * t + t)")).toBe("wrong");
  });
});
