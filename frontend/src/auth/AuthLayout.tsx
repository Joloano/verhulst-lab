import type { ReactNode } from "react";

import { Brand } from "../ui/Brand";
import { LogisticFigure } from "./LogisticFigure";

/** Folha à esquerda e curva no quadro: vale para entrar, criar conta e recuperar a senha. */
export function AuthLayout({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[28rem_1fr]">
      <main className="bg-surface px-6 py-8 sm:px-10 lg:min-h-screen lg:border-r-[6px] lg:border-wood">
        <p className="mb-10 text-accent">
          <a href="/" title="Ir para a página inicial" className="inline-block hover:text-accent-hover">
            <Brand size={24} />
          </a>
        </p>
        <h1 className="text-2xl leading-tight font-semibold text-balance">{title}</h1>
        <p className="mt-2 mb-6 text-sm text-muted">{lead}</p>
        {children}
      </main>
      <aside className="hidden items-center p-12 lg:flex">
        <LogisticFigure />
      </aside>
    </div>
  );
}
