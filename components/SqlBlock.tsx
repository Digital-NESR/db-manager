"use client";

import { CopyButton } from "./CopyButton";

/** A read-only, copyable SQL statement with an optional target label. */
export function SqlBlock({
  sql,
  target,
  tone = "neutral",
  note,
}: {
  sql: string;
  target?: string;
  tone?: "neutral" | "destructive" | "success" | "failure" | "tolerated";
  note?: string | null;
}) {
  const borderTone: Record<string, string> = {
    neutral: "border-line",
    destructive: "border-amber-500/40",
    success: "border-emerald-500/40",
    failure: "border-red-500/50",
    tolerated: "border-amber-500/30",
  };
  return (
    <div className={`rounded-md border ${borderTone[tone]} bg-surface`}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <div className="flex items-center gap-2 text-[11px] text-ink/60">
          {target && (
            <span className="rounded bg-ink/5 px-1.5 py-0.5 font-mono">{target}</span>
          )}
          {tone === "destructive" && (
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              destructive
            </span>
          )}
          {tone === "failure" && (
            <span className="font-semibold text-red-600 dark:text-red-400">failed</span>
          )}
          {tone === "tolerated" && (
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              tolerated
            </span>
          )}
          {tone === "success" && (
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              ok
            </span>
          )}
        </div>
        <CopyButton value={sql} />
      </div>
      <pre className="sql-scroll px-3 py-2 font-mono text-xs leading-relaxed text-ink">
        {sql}
      </pre>
      {note && <p className="px-3 pb-2 text-[11px] text-ink/50">{note}</p>}
    </div>
  );
}
