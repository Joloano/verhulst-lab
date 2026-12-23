import { EQUATIONS } from "../field/snapshot";
import { Markdown } from "../math/Markdown";
import { MathView } from "../math/MathView";
import { Button } from "../ui/Button";
import { type Problem, problemLatex, PROBLEMS, STAGES } from "./catalog";

/** Problemas prontos, na ordem da teoria. O professor escolhe um e o adapta à turma. */
export function ProblemBank({ onChoose }: { onChoose: (problem: Problem) => void }) {
  return (
    <div className="space-y-5 text-sm">
      <p className="text-muted">
        O enunciado entra no exercício, e você pode mudá-lo. O gabarito aparece só aqui.
      </p>
      {STAGES.map(({ id, title }) => (
        <section key={id} aria-label={title}>
          <h3 className="mb-1 font-semibold">{title}</h3>
          <ul className="border border-border">
            {PROBLEMS.filter((problem) => problem.stage === id).map((problem) => (
              <li key={problem.id} className="border-b border-border last:border-b-0">
                <details className="px-3 py-2">
                  <summary className="cursor-pointer">
                    <span className="font-medium">{problem.title}</span>{" "}
                    <span className="text-muted">({problem.area})</span>
                  </summary>
                  <Markdown source={problem.statement} />
                  <div className="mt-2 border-l-4 border-accent bg-surface-muted px-3 py-2">
                    <p className="font-medium">Para o professor</p>
                    <MathView
                      latex={problem.field ? EQUATIONS[problem.field.model] : problemLatex(problem)}
                      display
                    />
                    <Markdown source={problem.answer} />
                    <p>Teoria: {problem.theory}.</p>
                    <p>Para estudar: {problem.reading}.</p>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    className="my-2"
                    onClick={() => onChoose(problem)}
                  >
                    Usar este problema<span className="sr-only">: {problem.title}</span>
                  </Button>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
