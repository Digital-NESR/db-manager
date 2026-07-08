"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { CopyButton } from "@/components/CopyButton";
import { ResultPanel } from "@/components/ResultPanel";
import { postJson, generatePassword } from "@/lib/client-api";
import type { ActionResponse } from "@/lib/types";

export function CreateRoleForm({ databases }: { databases: string[] }) {
  const router = useRouter();
  const [role, setRole] = useState("");
  const [password, setPassword] = useState("");
  const [database, setDatabase] = useState("");
  const [showPw, setShowPw] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResponse | null>(null);
  const [createdPassword, setCreatedPassword] = useState<string | null>(null);

  const nameValid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(role);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    setCreatedPassword(null);
    const res = await postJson("/api/roles", {
      role,
      password,
      database: database || undefined,
    });
    setResult(res);
    if (res.ok && res.success) {
      setCreatedPassword(password);
      setRole("");
      setPassword("");
      router.refresh();
    }
    setBusy(false);
  }

  return (
    <div>
      <Card title="New login role" description="Creates a role with LOGIN and a password.">
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">
              Role name
            </label>
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g. app_reporting"
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            />
            {role.length > 0 && !nameValid && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Must match ^[A-Za-z_][A-Za-z0-9_]* (letters, digits, underscore).
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">
              Password
            </label>
            <div className="flex gap-2">
              <input
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter or generate a password"
                className="w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm text-ink outline-none focus:border-brand"
              />
              <button
                type="button"
                onClick={() => setPassword(generatePassword(20))}
                className="whitespace-nowrap rounded-md border border-line px-3 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5"
              >
                Generate
              </button>
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="whitespace-nowrap rounded-md border border-line px-3 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5"
              >
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
            <p className="mt-1 text-xs text-ink/50">
              8–128 printable ASCII characters. The password is never stored or
              written to the audit log.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">
              Target database for connection string (optional)
            </label>
            <select
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">— placeholder &lt;database&gt; —</option>
              {databases.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-ink/50">
              Grant access separately on the Manage Access page.
            </p>
          </div>

          <button
            type="submit"
            disabled={busy || !nameValid || password.length < 8}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create role"}
          </button>
        </form>
      </Card>

      {createdPassword && (
        <div className="mt-6 rounded-lg border border-brand/40 bg-brand-muted/40 p-4">
          <p className="text-xs font-semibold text-brand">
            Password (shown once — copy it now)
          </p>
          <div className="mt-2 flex items-center gap-2">
            <pre className="sql-scroll flex-1 rounded border border-line bg-panel px-2 py-1.5 font-mono text-sm text-ink">
              {createdPassword}
            </pre>
            <CopyButton value={createdPassword} />
          </div>
        </div>
      )}

      <ResultPanel result={result} />
    </div>
  );
}
