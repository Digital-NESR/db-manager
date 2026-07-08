"use client";

import { useState } from "react";
import { DataTable, type Column } from "@/components/DataTable";
import { Card, EmptyState } from "@/components/ui";
import { getJson } from "@/lib/client-api";
import type { ColumnRow, ConstraintRow } from "@/lib/queries";

interface SchemaData {
  database: string;
  columns: ColumnRow[];
  constraints: ConstraintRow[];
}

export function SchemaExportClient({ databases }: { databases: string[] }) {
  const [db, setDb] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SchemaData | null>(null);

  async function load() {
    if (!db) return;
    setBusy(true);
    setError(null);
    setData(null);
    const res = await getJson<SchemaData>(`/api/schema?db=${encodeURIComponent(db)}`);
    setBusy(false);
    if (res.ok && res.data) setData(res.data);
    else setError(res.error ?? "Failed to load schema.");
  }

  const columnCols: Column<ColumnRow>[] = [
    { key: "table_schema", label: "Schema" },
    { key: "table_name", label: "Table" },
    { key: "column_name", label: "Column" },
    { key: "data_type", label: "Type" },
    { key: "character_maximum_length", label: "Max len" },
    { key: "is_nullable", label: "Nullable" },
    { key: "column_default", label: "Default" },
  ];

  const constraintCols: Column<ConstraintRow>[] = [
    { key: "table_schema", label: "Schema" },
    { key: "table_name", label: "Table" },
    { key: "constraint_name", label: "Constraint" },
    { key: "constraint_type", label: "Type" },
    { key: "column_name", label: "Column" },
  ];

  const exportUrl = (format: string) =>
    `/api/schema/export?db=${encodeURIComponent(db)}&format=${format}`;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink/70">Database</label>
            <select
              value={db}
              onChange={(e) => setDb(e.target.value)}
              className="w-64 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
            >
              <option value="">— select database —</option>
              {databases.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={!db || busy}
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Loading…" : "Load schema"}
          </button>

          {data && (
            <div className="ml-auto flex flex-wrap gap-2">
              <a
                href={exportUrl("xlsx")}
                className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5"
              >
                Download .xlsx
              </a>
              <a
                href={exportUrl("csv-columns")}
                className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5"
              >
                Columns .csv
              </a>
              <a
                href={exportUrl("csv-constraints")}
                className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink/70 hover:bg-ink/5"
              >
                Constraints .csv
              </a>
            </div>
          )}
        </div>
        {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </Card>

      {!data && !error && (
        <EmptyState>Select a database and load its schema to preview and export.</EmptyState>
      )}

      {data && (
        <>
          <Card
            title={`Columns — ${data.database}`}
            description={`${data.columns.length} columns across all non-system schemas.`}
          >
            <DataTable
              columns={columnCols}
              rows={data.columns}
              initialSortKey="table_name"
              filterPlaceholder="Filter columns…"
            />
          </Card>
          <Card
            title={`Constraints — ${data.database}`}
            description={`${data.constraints.length} constraint rows.`}
          >
            <DataTable
              columns={constraintCols}
              rows={data.constraints}
              initialSortKey="table_name"
              filterPlaceholder="Filter constraints…"
            />
          </Card>
        </>
      )}
    </div>
  );
}
