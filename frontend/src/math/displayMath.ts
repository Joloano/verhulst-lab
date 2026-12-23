/** O remark-math só trata `$$` como bloco quando os delimitadores ocupam linhas próprias. */
export function expandDisplayMath(source: string): string {
  return source.replace(
    /^([ \t]*)\$\$(?!\$)(.+?)\$\$[ \t]*$/gm,
    (_, indent: string, latex: string) => `${indent}$$\n${indent}${latex.trim()}\n${indent}$$`,
  );
}
