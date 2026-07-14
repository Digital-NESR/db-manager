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

type Pending =
  | { kind: "create"; name: string; owner: string }
  | { kind: "set-owner"; name: string; owner: string }
  | { kind: "resync"; name: string };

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
  const [pending, setPending] = useState<Pending | null>(null);
  const [result, setResult] = useState<ActionResponse | null>(null);

  const nameValid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
  // A DB has a team group iff a role "<db>_team" exists.
  const teamGroups = new Set(roles);

  /** Run a plan request; open the confirm dialog or surface the result. */
  async function review(pendingOp: Pending, payload: Record<string, unknown>) {
    setBusy(true);
    setResult(null);
    const res = await postJson("/api/databases", { ...payload, mode: "plan" });
    setBusy(false);
    if (res.ok && res.plan) {
      setPending(pendingOp);
      setPlan(res.plan);
      setDialogOpen(true);
    } else {
      // e.g. "already owned" success no-op, or an error.
      setResult(res);
      router.refresh();
    }
  }

  function reviewCreate() {
    if (!nameValid) return;
    void review({ kind: "create", name, owner }, { op: "create", name, owner });
  }
  function reviewSetOwner(db: string, newOwner: string) {
    void review(
      { kind: "set-owner", name: db, owner: newOwner },
      { op: "set-owner", name: db, owner: newOwner }
    );
  }
  function reviewResync(db: string) {
    void review({ kind: "resync", name: db }, { op: "resync-team", name: db });
  }

  async function onConfirm() {
    if (!pending) return;
    const payload: Record<string, unknown> =
      pending.kind === "create"
        ? { op: "create", name: pending.name, owner: pending.owner }
        : pending.kind === "set-owner"
          ? { op: "set-owner", name: pending.name, owner: pending.owner }
          : { op: "resync-team", name: pending.name };

    setDialogBusy(true);
    const res = await postJson("/api/databases", { ...payload, mode: "execute" });
    setDialogBusy(false);
    setDialogOpen(false);
    setResult(res);
    if (res.ok && res.success && pending.kind === "create") setName("");
    setPending(null);
    router.refresh();
  }

  const columns: Column<DatabaseInfo>[] = [
    { key: "name", label: "Database" },
    {
      key: "owner",
      label: "Owner",
      value: (d) => d.owner,
      render: (d) => (
        <select
          value={d.owner}
          onChange={(e) => {
            if (e.target.value !== d.owner) reviewSetOwner(d.name, e.target.value);
          }}
          className="max-w-[16rem] rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink outline-none focus:border-brand"
          title="Change database owner"
        >
          {!roles.includes(d.owner) && <option value={d.owner}>{d.owner}</option>}
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
              {r === adminRole ? " (admin)" : ""}
            </option>
          ))}
        </select>
      ),
    },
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
    {
      key: "actions",
      label: "",
      value: () => "",
      render: (d) =>
        teamGroups.has(`${d.name}_team`) ? (
          <button
            type="button"
            onClick={() => reviewResync(d.name)}
            disabled={busy}
            className="whitespace-nowrap rounded border border-line px-2 py-1 text-[11px] font-medium text-ink/70 hover:bg-ink/5 disabled:opacity-50"
            title="Reassign objects created since the last sync to this DB's team group"
          >
            Re-sync team
          </button>
        ) : (
          <span className="text-[11px] text-ink/30">—</span>
        ),
    },
  ];

  const confirmTitle = !pending
    ? ""
    : pending.kind === "create"
      ? `Create database "${pending.name}" (owner ${pending.owner})`
      : pending.kind === "set-owner"
        ? `Change owner of "${pending.name}" to ${pending.owner}`
        : `Re-sync object ownership to the team for "${pending.name}"`;

  const confirmLabel = !pending
    ? "Run"
    : pending.kind === "create"
      ? "Create database"
      : pending.kind === "set-owner"
        ? "Change owner"
        : "Re-sync ownership";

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
          onClick={reviewCreate}
          disabled={!nameValid || busy}
          className="mt-4 rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Working…" : "Review SQL & create"}
        </button>
      </Card>

      <Card
        title="Databases"
        description="Change a database's owner inline (owner only). Use “Re-sync team” to pull objects created since the last sync back under the DB's team group."
      >
        <DataTable columns={columns} rows={databases} initialSortKey="name" />
      </Card>

      <ConfirmDialog
        open={dialogOpen}
        title={confirmTitle}
        plan={plan}
        busy={dialogBusy}
        confirmLabel={confirmLabel}
        onConfirm={onConfirm}
        onCancel={() => {
          setDialogOpen(false);
          setPending(null);
        }}
      />

      <ResultPanel result={result} />
    </div>
  );
}
