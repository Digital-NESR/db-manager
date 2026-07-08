"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/DataTable";
import { Card, Badge } from "@/components/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ResultPanel } from "@/components/ResultPanel";
import { postJson } from "@/lib/client-api";
import type { ActionResponse, PlanView } from "@/lib/types";
import type { DatabaseInfo } from "@/lib/queries";

export function DatabasesClient({
  databases,
  roles,
  adminRole,
}: {
  databases: DatabaseInfo[];
  roles: string[];
  adminRole: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState(adminRole);
  const [busy, setBusy] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [result, setResult] = useState<ActionResponse | null>(null);

  const nameValid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);

  async function onReview() {
    if (!nameValid) return;
    setBusy(true);
    setResult(null);
    const res = await postJson("/api/databases", { name, owner, mode: "plan" });
    setBusy(false);
    if (res.ok && res.plan) {
      setPlan(res.plan);
      setDialogOpen(true);
    } else {
      setResult(res);
    }
  }

  async function onConfirm() {
    setDialogBusy(true);
    const res = await postJson("/api/databases", { name, owner, mode: "execute" });
    setDialogBusy(false);
    setDialogOpen(false);
    setResult(res);
    if (res.ok && res.success) setName("");
    router.refresh();
  }

  const columns: Column<DatabaseInfo>[] = [
    { key: "name", label: "Database" },
    { key: "owner", label: "Owner" },
    {
      key: "public_connect",
      label: "PUBLIC connect",
      value: (d) => d.public_connect,
      render: (d) =>
        d.public_connect ? (
          <Badge tone="warn">open to PUBLIC</Badge>
        ) : (
          <Badge tone="good">isolated</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card
        title="Create a database"
        description="A new database is immediately isolated (PUBLIC CONNECT revoked)."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">
              Database name
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. reporting_prod"
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            />
            {name.length > 0 && !nameValid && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Must match ^[A-Za-z_][A-Za-z0-9_]*.
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">Owner</label>
            <select
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                  {r === adminRole ? " (admin, default)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="button"
          onClick={onReview}
          disabled={!nameValid || busy}
          className="mt-4 rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Building plan…" : "Review SQL & create"}
        </button>
      </Card>

      <Card title="Databases" description="All non-template databases.">
        <DataTable columns={columns} rows={databases} initialSortKey="name" />
      </Card>

      <ConfirmDialog
        open={dialogOpen}
        title={`Create database "${name}" (owner ${owner})`}
        plan={plan}
        busy={dialogBusy}
        confirmLabel="Create database"
        onConfirm={onConfirm}
        onCancel={() => setDialogOpen(false)}
      />

      <ResultPanel result={result} />
    </div>
  );
}
