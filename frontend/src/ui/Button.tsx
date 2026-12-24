import type { ButtonHTMLAttributes, Ref } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` é a ação principal: no máximo uma por área da tela. */
  variant?: "primary" | "secondary" | "danger";
  ref?: Ref<HTMLButtonElement>;
  size?: "sm" | "md" | "lg";
}

const VARIANTS = {
  primary: "border-accent bg-accent text-surface hover:border-accent-hover hover:bg-accent-hover",
  secondary: "border-control bg-surface text-text hover:border-accent hover:bg-surface-muted",
  danger: "border-danger bg-surface text-danger hover:bg-danger hover:text-surface",
};

const SIZES = {
  sm: "h-8 px-2.5",
  md: "h-9 px-3.5",
  lg: "h-11 w-full px-4 text-base",
};

const BASE =
  "inline-flex items-center justify-center gap-2 rounded border text-sm font-medium whitespace-nowrap transition-colors duration-100 active:translate-y-px disabled:translate-y-0 disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-muted disabled:text-muted pointer-coarse:min-h-11";

/** Aparência de botão para o que não pode ser um, como o rótulo de um campo de arquivo. */
export const buttonClass = `${BASE} ${SIZES.md} ${VARIANTS.secondary}`;

export function Button({ variant = "secondary", size = "md", className = "", ...props }: Props) {
  return (
    <button
      type="button"
      className={`${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
