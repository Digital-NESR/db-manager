"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, Badge } from "@/components/ui";
import type { AccessLevel, AccessMatrixRow } from "@/lib/queries";

const LEVEL_LABEL: Record<Exclude<AccessLevel, "none">, string> = {
  owner: "owner",
  team: "team",
  connect: "connect",
};

function Cell({ level, db }: { level: AccessLevel; db: string }) {
  if (level === "none") {
    return <span className="text-ink/20" aria-label={`no access to ${db}`}>·</span>;
  }
  const tone = level === "owner" ? "good" : level === "team" ? "brand" : "neutral";
  return (
    <Badge tone={tone}>
      <span title={`${LEVEL_LABEL[level]} — ${db}`}>{LEVEL_LABEL[level]}</span>
    </Badge>
  );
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
  const [onlyWithAccess, setOnlyWithAccess] = useState(false);

  const shownDbs = useMemo(() => {
    const q = dbFilter.trim().toLowerCase();
    return q ? databases.filter((d) => d.toLowerCase().includes(q)) : databases;
  }, [databases, dbFilter]);

  const shownRows = useMemo(() => {
    const q = userFilter.trim().toLowerCase();
    let out = q ? rows.filter((r) => r.role.toLowerCase().includes(q)) : rows;
    if (onlyWithAccess) out = out.filter((r) => r.count > 0);
    return out;
  }, [rows, userFilter, onlyWithAccess]);

  return (
    <Card
      title="User → database access"
      description="Every login role and the databases it can reach (via direct grants or team/group membership). Owner ⊃ team ⊃ connect."
    >
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          placeholder="Filter users…"
          className="w-52 rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-brand"
        />
        <input
          value={dbFilter}
          onChange={(e) => setDbFilter(e.target.value)}
          placeholder="Filter databases…"
          className="w-52 rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-brand"
        />
        <label className="flex items-center gap-1.5 text-xs text-ink/70">
          <input
            type="checkbox"
            checked={onlyWithAccess}
            onChange={(e) => setOnlyWithAccess(e.target.checked)}
          />
          Only users with access
        </label>
        <span className="ml-auto text-xs text-ink/50">
          {shownRows.length}/{rows.length} users · {shownDbs.length}/{databases.length} dbs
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
              <th className="sticky left-0 z-10 min-w-[12rem] bg-ink/5 px-2 py-1.5 font-semibold text-ink/70">
                User
              </th>
              <th className="px-2 py-1.5 text-center font-semibold text-ink/70">DBs</th>
              {shownDbs.map((d) => (
                <th
                  key={d}
                  className="whitespace-nowrap px-2 py-1.5 text-center font-semibold text-ink/70"
                >
                  <Link
                    href={`/dashboard/${encodeURIComponent(d)}`}
                    className="hover:text-brand hover:underline"
                    title={`Drill into ${d}`}
                  >
                    {d}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownRows.length === 0 ? (
              <tr>
                <td
                  colSpan={shownDbs.length + 2}
                  className="px-3 py-6 text-center text-ink/40"
                >
                  No matching users.
                </td>
              </tr>
            ) : (
              shownRows.map((r) => (
                <tr key={r.role} className="border-t border-line hover:bg-ink/[0.03]">
                  <td className="sticky left-0 z-10 min-w-[12rem] bg-panel px-2 py-1.5 font-medium text-ink">
                    {r.role}
                  </td>
                  <td className="px-2 py-1.5 text-center text-ink/60">{r.count}</td>
                  {shownDbs.map((d) => (
                    <td key={d} className="px-2 py-1.5 text-center">
                      <Cell level={r.access[d] ?? "none"} db={d} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
