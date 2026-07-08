"use client";

import type { PlanView } from "@/lib/types";
import { SqlBlock } from "./SqlBlock";

/**
 * Confirmation dialog shown before any destructive action. Lists the exact SQL
 * statements (with target) and any warnings before the admin proceeds.
 */
export function ConfirmDialog({
  open,
  title,
  plan,
  busy,
  confirmLabel = "Run these statements",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  plan: PlanView | null;
  busy?: boolean;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open || !plan) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-3xl rounded-lg border border-line bg-panel shadow-xl">
        <header className="border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-ink/60">
            Review the exact SQL below. {plan.destructiveCount > 0 && (
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                {plan.destructiveCount} destructive statement
                {plan.destructiveCount === 1 ? "" : "s"}.
              </span>
            )}
          </p>
        </header>

        <div className="max-h-[55vh] space-y-3 overflow-y-auto px-5 py-4">
          {plan.warnings.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
              <ul className="list-disc space-y-1 pl-5 text-xs text-amber-800 dark:text-amber-200">
                {plan.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {plan.statements.map((s, i) => (
            <SqlBlock
              key={i}
              sql={s.sql}
              target={s.target}
              tone={s.destructive ? "destructive" : "neutral"}
              note={s.note}
            />
          ))}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-md border border-line px-3 py-1.5 text-sm font-medium text-ink/70 hover:bg-ink/5 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? "Running…" : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
