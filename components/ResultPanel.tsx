"use client";

import type { ActionResponse, StatementStatus } from "@/lib/types";
import { SqlBlock } from "./SqlBlock";
import { CopyButton } from "./CopyButton";

function toneFor(status: StatementStatus) {
  if (status === "failure") return "failure" as const;
  if (status === "tolerated") return "tolerated" as const;
  return "success" as const;
}

/**
 * Persistent per-action result panel: status, human summary, and the exact SQL
 * that was executed (read-only, copyable). Also renders new-user connection
 * strings when present.
 */
export function ResultPanel({ result }: { result: ActionResponse | null }) {
  if (!result) return null;

  const failed = result.ok === false || result.success === false;
  const headerTone = failed
    ? "border-red-500/50 bg-red-500/5"
    : "border-emerald-500/50 bg-emerald-500/5";

  return (
    <div className={`mt-6 rounded-lg border ${headerTone} p-4`}>
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold text-white ${
            failed ? "bg-red-600" : "bg-emerald-600"
          }`}
        >
          {failed ? "!" : "✓"}
        </span>
        <span className="text-sm font-semibold text-ink">
          {failed ? "Action failed" : "Action completed"}
        </span>
      </div>

      {(result.summary || result.error) && (
        <p className="mt-2 text-sm text-ink/80">{result.summary || result.error}</p>
      )}

      {result.connectionStrings && (
        <div className="mt-4 rounded-md border border-brand/30 bg-brand-muted/40 p-3">
          <p className="text-xs font-semibold text-brand">
            Connection details (shown once — copy them now)
          </p>
          <div className="mt-2 space-y-2">
            <ConnField label="URI" value={result.connectionStrings.uri} />
            <ConnField
              label="libpq keyword/value"
              value={result.connectionStrings.keyword}
            />
            {result.connectionStrings.database === "<database>" && (
              <p className="text-[11px] text-ink/60">
                No database granted yet — the placeholder &lt;database&gt; will be the
                database this user is later granted access to.
              </p>
            )}
          </div>
        </div>
      )}

      {result.results && result.results.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold text-ink/70">
            SQL executed ({result.results.length} statement
            {result.results.length === 1 ? "" : "s"})
          </p>
          {result.results.map((r, i) => (
            <SqlBlock
              key={i}
              sql={r.sql}
              target={r.target}
              tone={toneFor(r.status)}
              note={r.error ?? r.note ?? null}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ConnField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-medium text-ink/60">{label}</span>
        <CopyButton value={value} />
      </div>
      <pre className="sql-scroll rounded border border-line bg-panel px-2 py-1.5 font-mono text-xs text-ink">
        {value}
      </pre>
    </div>
  );
}
