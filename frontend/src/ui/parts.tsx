import { Component, type ComponentType, lazy, type ReactNode, Suspense } from "react";

import { isMissingFile } from "../api/client";
import { Button } from "./Button";
import { Loading } from "./LoadState";

/** Trocado nos testes, que não navegam. */
export const browser = { reload: () => window.location.reload() };

/** Abas que já provocaram uma recarga e cujo arquivo ainda não chegou. */
const KEY = "verhulst.reloaded";
const pending = () => (sessionStorage.getItem(KEY) ?? "").split(" ").filter(Boolean);
const remember = (names: string[]) => sessionStorage.setItem(KEY, names.join(" "));

const isServerUp = () =>
  fetch("/", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5_000) }).then(
    (response) => response.ok,
    () => false,
  );

/** Falso se já recarregou por esta aba ou se não adianta recarregar agora. */
async function reloadOnce(name: string): Promise<boolean> {
  if (pending().includes(name)) return false;
  // Sem rede, recarregar trocaria o sistema pela tela de erro do navegador.
  if (!(await isServerUp())) return false;
  remember([...pending(), name]);
  browser.reload();
  return true;
}

/**
 * Aba baixada só quando é aberta. Depois de uma atualização do sistema, uma página que já estava
 * aberta pede arquivos que não existem mais. Recarregá-la traz os novos: isso é feito sozinho, uma
 * única vez, e se não bastar o erro segue para `Part`, que o explica.
 */
export function lazyPage<P extends object>(name: string, load: () => Promise<ComponentType<P>>) {
  return lazy(async () => {
    try {
      const page = await load();
      remember(pending().filter((other) => other !== name));
      return { default: page };
    } catch (error) {
      // Continua "Carregando…" até a página sair.
      if (isMissingFile(error) && (await reloadOnce(name))) await new Promise(() => {});
      throw error;
    }
  });
}

interface Failure {
  error: unknown;
}

interface BoundaryProps {
  children: ReactNode;
  /** O que mostrar no lugar de um trecho pequeno, como um campo. */
  fallback?: ReactNode;
}

/** Contém a falha de um trecho. Sem isto, o React apaga a página inteira. */
export class ErrorBoundary extends Component<BoundaryProps, { failure: Failure | null }> {
  override state: { failure: Failure | null } = { failure: null };

  static getDerivedStateFromError(error: unknown) {
    return { failure: { error } };
  }

  override render() {
    const { failure } = this.state;
    if (!failure) return this.props.children;
    return (
      this.props.fallback ?? (
        <div
          role="alert"
          className="m-4 w-fit max-w-lg space-y-3 border border-border bg-surface p-4 text-sm"
        >
          <p>
            {isMissingFile(failure.error)
              ? "Esta parte não pôde ser baixada. O sistema pode ter sido atualizado, ou a conexão falhou."
              : "Esta parte parou de funcionar."}
          </p>
          <Button onClick={() => browser.reload()}>Recarregar a página</Button>
        </div>
      )
    );
  }
}

/** Trecho da página com a própria espera e a própria falha: o resto da tela continua. */
export const Part = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary>
    <Suspense fallback={<Loading />}>{children}</Suspense>
  </ErrorBoundary>
);

/** Recarregar apagaria o que a pessoa já digitou no formulário: ela decide quando. */
export const FieldFailure = () => (
  <p role="alert" className="rounded border border-danger p-3 text-sm text-danger">
    Este campo não pôde ser aberto. Copie o que já escreveu e recarregue a página.
  </p>
);
