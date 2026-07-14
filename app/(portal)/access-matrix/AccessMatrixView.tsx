"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { Card, Badge } from "@/components/ui";
import { getJson } from "@/lib/client-api";
import type { AccessLevel, AccessMatrixRow } from "@/lib/queries";

const LEVEL_LABEL: Record<Exclude<AccessLevel, "none">, string> = {
  owner: "owner",
  team: "team",
  connect: "connect",
};

function Cell({ level, label }: { level: AccessLevel; label: string }) {
  if (level === "none") {
    return <span className="text-ink/20" aria-label={`no access: ${label}`}>·</span>;
  }
  const tone = level === "owner" ? "good" : level === "team" ? "brand" : "neutral";
  return (
    <Badge tone={tone}>
      <span title={`${LEVEL_LABEL[level]} — ${label}`}>{LEVEL_LABEL[level]}</span>
    </Badge>
  );
}

interface TableRow {
  schemaname: string;
  tablename: string;
  tableowner: string;
}
interface DbTablesState {
  loading: boolean;
  error?: string;
  tables?: TableRow[];
}

export function AccessMatrixView({
  databases,
  rows,
}: {
  databases: string[];
  rows: AccessMatrixRow[];
}) {
  const [userFilter, setUserFilter] = useState("");
  const [dbFilter, setDbFilter] = useState("");
  const [hideEmptyUsers, setHideEmptyUsers] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [tablesByDb, setTablesByDb] = useState<Record<string, DbTablesState>>({});

  // Access lookup keyed by role.
  const byRole = useMemo(
    () => new Map(rows.map((r) => [r.role, r.access])),
    [rows]
  );

  const shownUsers = useMemo(() => {
    const q = userFilter.trim().toLowerCase();
    let users = rows.map((r) => r.role);
    if (q) users = users.filter((u) => u.toLowerCase().includes(q));
    if (hideEmptyUsers) {
      users = users.filter((u) => {
        const acc = byRole.get(u);
        return acc ? Object.values(acc).some((l) => l !== "none") : false;
      });
    }
    return users;
  }, [rows, byRole, userFilter, hideEmptyUsers]);

  const shownDbs = useMemo(() => {
    const q = dbFilter.trim().toLowerCase();
    return q ? databases.filter((d) => d.toLowerCase().includes(q)) : databases;
  }, [databases, dbFilter]);

  const accessCountForDb = (db: string) =>
    shownUsers.filter((u) => (byRole.get(u)?.[db] ?? "none") !== "none").length;

  async function toggle(db: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(db)) next.delete(db);
      else next.add(db);
      return next;
    });
    if (!tablesByDb[db]) {
      setTablesByDb((prev) => ({ ...prev, [db]: { loading: true } }));
      const res = await getJson<{ tables: TableRow[] }>(
        `/api/db-tables?db=${encodeURIComponent(db)}`
      );
      setTablesByDb((prev) => ({
        ...prev,
        [db]:
          res.ok && res.data
            ? { loading: false, tables: res.data.tables }
            : { loading: false, error: res.error ?? "Failed to load tables." },
      }));
    }
  }

  const totalCols = shownUsers.length + 2; // database + count + users

  return (
    <Card
      title="Database → user access"
      description="Each database and the login users that can reach it (via direct grants or team/group membership). Expand a row to see its tables and owners. Owner ⊃ team ⊃ connect."
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          value={dbFilter}
          onChange={(e) => setDbFilter(e.target.value)}
          placeholder="Filter databases…"
          className="w-52 rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-brand"
        />
        <input
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          placeholder="Filter users…"
          className="w-52 rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-brand"
        />
        <label className="flex items-center gap-1.5 text-xs text-ink/70">
          <input
            type="checkbox"
            checked={hideEmptyUsers}
            onChange={(e) => setHideEmptyUsers(e.target.checked)}
          />
          Hide users with no access
        </label>
        <span className="ml-auto text-xs text-ink/50">
          {shownDbs.length}/{databases.length} dbs · {shownUsers.length}/{rows.length} users
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] text-ink/60">
        <span className="font-medium text-ink/70">Legend:</span>
        <span className="flex items-center gap-1">
          <Badge tone="good">owner</Badge> owns the DB (or its owning group)
        </span>
        <span className="flex items-center gap-1">
          <Badge tone="brand">team</Badge> member of &lt;db&gt;_team
        </span>
        <span className="flex items-center gap-1">
          <Badge tone="neutral">connect</Badge> CONNECT only
        </span>
        <span className="flex items-center gap-1">
          <span className="text-ink/30">·</span> no access
        </span>
      </div>

      <div className="overflow-x-auto rounded-md border border-line">
        <table className="border-collapse text-left text-xs">
          <thead className="bg-ink/5">
            <tr>
              <th className="sticky left-0 z-10 min-w-[14rem] bg-ink/5 px-2 py-1.5 font-semibold text-ink/70">
                Database
              </th>
              <th className="px-2 py-1.5 text-center font-semibold text-ink/70">Users</th>
              {shownUsers.map((u) => (
                <th
                  key={u}
                  className="whitespace-nowrap px-2 py-1.5 text-center font-semibold text-ink/70"
                >
                  {u}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownDbs.length === 0 ? (
              <tr>
                <td colSpan={totalCols} className="px-3 py-6 text-center text-ink/40">
                  No matching databases.
                </td>
              </tr>
            ) : (
              shownDbs.map((db) => {
                const isOpen = expanded.has(db);
                const state = tablesByDb[db];
                return (
                  <Fragment key={db}>
                    <tr className="border-t border-line hover:bg-ink/[0.03]">
                      <td className="sticky left-0 z-10 min-w-[14rem] bg-panel px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggle(db)}
                            className="flex items-center gap-1 font-medium text-ink hover:text-brand"
                            aria-expanded={isOpen}
                            title="Show tables & owners"
                          >
                            <span className="inline-block w-3 text-ink/50">
                              {isOpen ? "▾" : "▸"}
                            </span>
                            {db}
                          </button>
                          <Link
                            href={`/dashboard/${encodeURIComponent(db)}`}
                            className="text-[11px] text-ink/40 hover:text-brand hover:underline"
                            title="Open full drilldown"
                          >
                            ↗
                          </Link>
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-center text-ink/60">
                        {accessCountForDb(db)}
                      </td>
                      {shownUsers.map((u) => (
                        <td key={u} className="px-2 py-1.5 text-center">
                          <Cell level={byRole.get(u)?.[db] ?? "none"} label={`${u} → ${db}`} />
                        </td>
                      ))}
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-line bg-ink/[0.02]">
                        <td colSpan={totalCols} className="px-3 py-2">
                          <TableList db={db} state={state} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function TableList({ db, state }: { db: string; state?: DbTablesState }) {
  if (!state || state.loading) {
    return <p className="text-xs text-ink/50">Loading tables for “{db}”…</p>;
  }
  if (state.error) {
    return <p className="text-xs text-red-600 dark:text-red-400">{state.error}</p>;
  }
  const tables = state.tables ?? [];
  if (tables.length === 0) {
    return <p className="text-xs text-ink/50">No tables in “{db}”.</p>;
  }
  return (
    <div className="max-w-3xl">
      <p className="mb-1 text-[11px] font-semibold text-ink/60">
        {tables.length} table{tables.length === 1 ? "" : "s"} in {db}
      </p>
      <div className="overflow-x-auto rounded border border-line">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead className="bg-ink/5">
            <tr>
              <th className="px-2 py-1 font-semibold text-ink/60">Schema</th>
              <th className="px-2 py-1 font-semibold text-ink/60">Table</th>
              <th className="px-2 py-1 font-semibold text-ink/60">Owner</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((t) => (
              <tr key={`${t.schemaname}.${t.tablename}`} className="border-t border-line">
                <td className="px-2 py-1 text-ink/70">{t.schemaname}</td>
                <td className="px-2 py-1 text-ink">{t.tablename}</td>
                <td className="px-2 py-1 text-ink/70">{t.tableowner}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
