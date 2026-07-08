"use client";

import { useState } from "react";
import { DataTable, type Column } from "@/components/DataTable";
import { Card, Badge } from "@/components/ui";
import { getJson } from "@/lib/client-api";
import type { AuditRow } from "@/lib/audit";

interface AuditResponse {
  rows: AuditRow[];
  actions: string[];
}

export function AuditLogClient({
  initialRows,
  initialActions,
}: {
  initialRows: AuditRow[];
  initialActions: string[];
}) {
  const [rows, setRows] = useState<AuditRow[]>(initialRows);
  const [actions, setActions] = useState<string[]>(initialActions);
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    setBusy(true);
    setError(null);
    const params = new URLSearchParams();
    if (action) params.set("action", action);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const res = await getJson<AuditResponse>(`/api/audit?${params.toString()}`);
    setBusy(false);
    if (res.ok && res.data) {
      setRows(res.data.rows);
      setActions(res.data.actions);
    } else {
      setError(res.error ?? "Failed to load audit log.");
    }
  }

  function reset() {
    setAction("");
    setFrom("");
    setTo("");
    void reload();
  }

  async function reload() {
    setBusy(true);
    const res = await getJson<AuditResponse>(`/api/audit`);
    setBusy(false);
    if (res.ok && res.data) {
      setRows(res.data.rows);
      setActions(res.data.actions);
    }
  }

  const columns: Column<AuditRow>[] = [
    {
      key: "created_at",
      label: "When",
      render: (r) => <span className="whitespace-nowrap font-mono">{r.created_at}</span>,
    },
    { key: "action", label: "Action" },
    { key: "target_role", label: "Role" },
    { key: "target_db", label: "Database" },
    {
      key: "status",
      label: "Status",
      render: (r) =>
        r.status === "success" ? (
          <Badge tone="good">success</Badge>
        ) : (
          <Badge tone="bad">failure</Badge>
        ),
    },
    {
      key: "sql_executed",
      label: "SQL",
      render: (r) => (
        <code className="block max-w-md whitespace-pre-wrap break-all font-mono text-[11px] text-ink/80">
          {r.sql_executed}
        </code>
      ),
    },
    {
      key: "error",
      label: "Error",
      render: (r) =>
        r.error ? (
          <span className="block max-w-xs break-words text-[11px] text-red-600 dark:text-red-400">
            {r.error}
          </span>
        ) : (
          <span className="text-ink/30">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">Action</label>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-52 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">All actions</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">From</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">To</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            />
          </div>
          <button
            type="button"
            onClick={apply}
            disabled={busy}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Loading…" : "Apply filters"}
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={busy}
            className="rounded-md border border-line px-4 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5 disabled:opacity-50"
          >
            Reset
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </Card>

      <Card
        title="Audit log"
        description="Every mutating action, newest first. Secrets are redacted from stored SQL."
      >
        <DataTable
          columns={columns}
          rows={rows}
          filterPlaceholder="Search log…"
          emptyText="No audit entries yet (rows are newest-first)."
        />
      </Card>
    </div>
  );
}
