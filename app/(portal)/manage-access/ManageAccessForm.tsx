"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ResultPanel } from "@/components/ResultPanel";
import { postJson } from "@/lib/client-api";
import type { ActionResponse, PlanView } from "@/lib/types";

type Action = "grant" | "revoke";
type Preset = "read-only" | "read-write" | "full-owner" | "developer-team";
type OwnerModel = "A" | "B";

const PRESET_INFO: Record<Preset, string> = {
  "read-only": "CONNECT + USAGE on schema public + SELECT on all tables (and future tables).",
  "read-write":
    "Read-only plus INSERT/UPDATE/DELETE on tables and USAGE/SELECT on sequences (and future objects).",
  "developer-team":
    "Shared team: a per-DB group role owns the schema + all existing tables and the user joins it, so every member can read/write AND alter/drop every table and create new ones. First use converts the database (reassigns existing objects to the team); adding more users is instant. The database owner is unchanged.",
  "full-owner": "Grants ownership of the database and schema. Choose an ownership model below.",
};

export function ManageAccessForm({
  roles,
  databases,
  adminRole,
}: {
  roles: string[];
  databases: string[];
  adminRole: string;
}) {
  const router = useRouter();
  const [role, setRole] = useState("");
  const [database, setDatabase] = useState("");
  const [action, setAction] = useState<Action>("grant");
  const [preset, setPreset] = useState<Preset>("read-only");
  const [ownerModel, setOwnerModel] = useState<OwnerModel>("A");

  const [busy, setBusy] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [result, setResult] = useState<ActionResponse | null>(null);
  // Snapshot of the exact params the previewed plan was built from, so confirm
  // executes what was shown even if the form changes behind the dialog.
  const [pendingBody, setPendingBody] = useState<Record<string, unknown> | null>(null);

  const ready = role && database;

  function payload(mode: "plan" | "execute") {
    return {
      role,
      database,
      action,
      preset: action === "grant" ? preset : undefined,
      ownerModel: action === "grant" && preset === "full-owner" ? ownerModel : undefined,
      mode,
    };
  }

  async function onReview() {
    if (!ready) return;
    setBusy(true);
    setResult(null);
    const res = await postJson("/api/access", payload("plan"));
    setBusy(false);
    if (res.ok && res.plan) {
      setPendingBody(payload("execute"));
      setPlan(res.plan);
      setDialogOpen(true);
    } else {
      setResult(res);
    }
  }

  async function onConfirm() {
    if (!pendingBody) return;
    setDialogBusy(true);
    const res = await postJson("/api/access", pendingBody);
    setDialogBusy(false);
    setDialogOpen(false);
    setPendingBody(null);
    setResult(res);
    router.refresh();
  }

  const title =
    action === "grant"
      ? `Grant "${preset}" to ${role || "…"} on ${database || "…"}`
      : `Revoke access for ${role || "…"} on ${database || "…"}`;

  return (
    <div>
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">— select role —</option>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">Database</label>
            <select
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">— select database —</option>
              {databases.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4">
          <span className="mb-1 block text-xs font-medium text-ink/70">Action</span>
          <div className="inline-flex overflow-hidden rounded-md border border-line">
            {(["grant", "revoke"] as Action[]).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAction(a)}
                className={`px-4 py-1.5 text-sm font-medium capitalize ${
                  action === a ? "bg-brand text-brand-fg" : "text-ink/70 hover:bg-ink/5"
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        {action === "grant" && (
          <div className="mt-4">
            <label className="mb-1 block text-xs font-medium text-ink/70">Preset</label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as Preset)}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand sm:w-72"
            >
              <option value="read-only">Read-only</option>
              <option value="read-write">Read-write</option>
              <option value="developer-team">Developer (team)</option>
              <option value="full-owner">Full-owner</option>
            </select>
            <p className="mt-1 text-xs text-ink/50">{PRESET_INFO[preset]}</p>
          </div>
        )}

        {action === "grant" && preset === "full-owner" && (
          <div className="mt-4 space-y-3">
            <span className="block text-xs font-medium text-ink/70">Ownership model</span>
            <ModelOption
              selected={ownerModel === "A"}
              onSelect={() => setOwnerModel("A")}
              badge="Recommended"
              title="(A) Group-role co-ownership"
              body={`Creates a group role "${database || "<db>"}_owners", adds ${role || "the user"} AND ${adminRole} as members, then transfers database + schema ownership to the group and reassigns admin-owned objects to it. Both the admin and the user keep full control — best when the hosted app still uses admin credentials.`}
            />
            <ModelOption
              selected={ownerModel === "B"}
              onSelect={() => setOwnerModel("B")}
              title="(B) Direct ownership transfer"
              body={`Transfers database + schema ownership directly to ${role || "the user"} and reassigns the current owner's objects to them. Single owner. Because ${adminRole} is not a superuser, it may lose the ability to DROP/ALTER that user's objects afterward.`}
            />
          </div>
        )}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onReview}
            disabled={!ready || busy}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Building plan…" : "Review SQL & run"}
          </button>
          <span className="text-xs text-ink/50">
            You will see the exact SQL and confirm before anything runs.
          </span>
        </div>
      </Card>

      <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-ink/70">
        <span className="font-semibold text-amber-700 dark:text-amber-300">
          Auto-isolation is always on.
        </span>{" "}
        Every grant also revokes the default PUBLIC CONNECT on all user databases, so
        users can only reach databases they were explicitly granted. Explicit per-role
        grants are preserved.
      </div>

      <ConfirmDialog
        open={dialogOpen}
        title={title}
        plan={plan}
        busy={dialogBusy}
        onConfirm={onConfirm}
        onCancel={() => {
          setDialogOpen(false);
          setPendingBody(null);
        }}
      />

      <ResultPanel result={result} />
    </div>
  );
}

function ModelOption({
  selected,
  onSelect,
  title,
  body,
  badge,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  body: string;
  badge?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`block w-full rounded-md border p-3 text-left transition-colors ${
        selected ? "border-brand bg-brand-muted/40" : "border-line hover:bg-ink/5"
      }`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full border ${
            selected ? "border-brand bg-brand" : "border-ink/30"
          }`}
        />
        <span className="text-sm font-semibold text-ink">{title}</span>
        {badge && (
          <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-brand-fg">
            {badge}
          </span>
        )}
      </div>
      <p className="mt-1.5 pl-5 text-xs text-ink/60">{body}</p>
    </button>
  );
}
