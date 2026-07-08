import type { ReactNode } from "react";

/** Non-interactive presentational primitives (safe in server components). */

export function Card({
  title,
  description,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border border-line bg-panel shadow-sm ${className}`}
    >
      {(title || description) && (
        <header className="border-b border-line px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
          {description && (
            <p className="mt-0.5 text-xs text-ink/60">{description}</p>
          )}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "good" | "warn" | "bad" | "brand";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-ink/5 text-ink/70 border-line",
    good: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
    warn: "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300",
    bad: "bg-red-500/10 text-red-700 border-red-500/30 dark:text-red-300",
    brand: "bg-brand-muted text-brand border-brand/30",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function BoolBadge({ value }: { value: boolean }) {
  return <Badge tone={value ? "good" : "neutral"}>{value ? "yes" : "no"}</Badge>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div>
        <h1 className="text-lg font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-ink/60">{description}</p>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-line px-4 py-6 text-center text-sm text-ink/50">
      {children}
    </div>
  );
}
