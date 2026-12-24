import type { KeyboardEvent, ReactNode } from "react";

interface Props<T extends string> {
  label: string;
  options: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  /** Sobre a barra superior escura. */
  inverse?: boolean;
}

export function Tabs<T extends string>({
  label,
  options,
  value,
  onChange,
  inverse = false,
}: Props<T>) {
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    const index = options.findIndex((option) => option.id === value);
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    event.preventDefault();
    onChange(option.id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className={`flex overflow-x-auto ${inverse ? "max-sm:flex-wrap" : ""}`} onKeyDown={move}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={option.id === value}
          tabIndex={option.id === value ? 0 : -1}
          onClick={() => onChange(option.id)}
          className={`border-b-2 border-transparent text-sm whitespace-nowrap -outline-offset-2 aria-selected:font-medium ${
            inverse
              ? "h-12 px-3 max-sm:h-10 text-chalk max-md:px-2 max-sm:px-1.5 lg:max-bar:px-2 hover:bg-wood-dark aria-selected:border-chalk-yellow aria-selected:text-chalk-yellow"
              : "h-10 px-3 text-muted hover:text-text aria-selected:border-accent aria-selected:text-text"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
