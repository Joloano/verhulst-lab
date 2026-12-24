import type { NotebookContent, SectionId } from "../api/notebooks";

export const SECTIONS: readonly { id: SectionId; title: string; guide: string }[] = [
  {
    id: "abstract",
    title: "Resumo",
    guide:
      "Escreva por último, em um parágrafo: o problema, como você o estudou, o que encontrou e por que importa.",
  },
  { id: "keywords", title: "Palavras-chave", guide: "De três a cinco, separadas por ponto e vírgula." },
  {
    id: "introduction",
    title: "Introdução",
    guide:
      "Apresente a situação-problema antes da matemática. Que pergunta você quer responder? A quem ela interessa?",
  },
  {
    id: "theory",
    title: "Referencial teórico",
    guide:
      "Explique com as suas palavras a teoria que sustenta a solução e cite de onde ela vem, como em (ZILL, 2016).",
  },
  {
    id: "methods",
    title: "Metodologia",
    guide:
      "Conte o caminho: como o problema virou equação, que hipóteses você fez e que métodos usou, analíticos, gráficos ou numéricos.",
  },
  {
    id: "development",
    title: "Desenvolvimento",
    guide:
      "Modele e resolva. Traga uma solução que você já publicou e explique cada passo para quem não estava na turma.",
  },
  {
    id: "results",
    title: "Resultados e discussão",
    guide:
      "O que a solução diz sobre o problema? Compare com a sua previsão e com dados reais, se houver. Onde o modelo falha?",
  },
  {
    id: "conclusion",
    title: "Considerações finais",
    guide: "Responda à pergunta da introdução, reconheça os limites e proponha um próximo problema.",
  },
];

/** Bibliografia do projeto de pesquisa. */
export const LIBRARY: readonly string[] = [
  "BOYCE, W. E.; DIPRIMA, R. C. **Elementary Differential Equations and Boundary Value Problems**. 9. ed. John Wiley & Sons, 2009.",
  "DULLIUS, M. M.; ARAUJO, I. S.; VEIT, E. A. Ensino e Aprendizagem de Equações Diferenciais com Abordagem Gráfica, Numérica e Analítica: uma experiência em Cursos de Engenharia. **Bolema**: Boletim de Educação Matemática, v. 24, p. 17-42, 2011.",
  "EVES, H. **Introdução à história da matemática**. Campinas: Unicamp, 2004.",
  "ONUCHIC, L. R.; ALLEVATO, N. S. G. Novas reflexões sobre o ensino-aprendizagem de matemática através da resolução de problemas. In: BICUDO, M. A. V.; BORBA, M. C. (Orgs.). **Educação Matemática**: pesquisa em movimento. São Paulo: Cortez, 2004. p. 213-231.",
  "ŠOLÍN, P. **Partial Differential Equations and the Finite Element Method**. John Wiley & Sons, 2005.",
  "ZILL, D. G. **Equações diferenciais com aplicações em modelagem**. São Paulo: Cengage Learning, 2016.",
];

const surnames = (reference: string): string[] => {
  // Os autores vêm antes do título: "SOBRENOME, N. S.; SOBRENOME, N."
  const names: string[] = [];
  for (const part of reference.split(";")) {
    const match = /^\s*(\p{Lu}[\p{Lu}'’ -]+),/u.exec(part);
    if (!match?.[1]) break;
    names.push(match[1].trim());
    // Depois das iniciais do último autor vem o título, e outros nomes ali são organizadores.
    if (!/^[^,]+,(?:\s*\p{Lu}\.)+\s*$/u.test(part)) break;
  }
  return names;
};

/** Como citar no texto, por exemplo `(BOYCE; DIPRIMA, 2009)`. */
export function citation(reference: string): string {
  const year = reference.match(/\b(?:1[89]|20)\d{2}\b/g)?.at(-1);
  const authors = surnames(reference).join("; ") || reference.split(/[.,]/)[0]?.trim();
  return `(${[authors, year].filter(Boolean).join(", ")})`;
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Referências da lista que o texto nunca menciona: ou se cita, ou se tira. */
export function uncited({ sections, references }: NotebookContent): string[] {
  const text = plain(Object.values(sections).join(" "));
  return references.filter((reference) => {
    const [first] = surnames(reference);
    return first !== undefined && !text.includes(plain(first));
  });
}

/** Ordem alfabética, sem que acentos mandem nomes para o fim. */
export const sortReferences = (references: readonly string[]) =>
  [...references].sort((a, b) => a.localeCompare(b, "pt-BR"));
