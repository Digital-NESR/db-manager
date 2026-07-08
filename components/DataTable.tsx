"use client";

import { useMemo, useState, type ReactNode } from "react";

export interface Column<T> {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  /** Value used for filtering/sorting if different from row[key]. */
  value?: (row: T) => string | number | boolean | null;
}

/** Sortable + globally-filterable table. */
export function DataTable<T>({
  columns,
  rows,
  initialSortKey,
  filterPlaceholder = "Filter…",
  emptyText = "No rows.",
  dense = true,
}: {
  columns: Column<T>[];
  rows: T[];
  initialSortKey?: string;
  filterPlaceholder?: string;
  emptyText?: string;
  dense?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey ?? null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const cellValue = (row: T, col: Column<T>): string | number | boolean | null => {
    if (col.value) return col.value(row);
    const v = (row as Record<string, unknown>)[col.key];
    return v as string | number | boolean | null;
  };

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let out = rows;
    if (q) {
      out = rows.filter((row) =>
        columns.some((col) => {
          const v = cellValue(row, col);
          return v != null && String(v).toLowerCase().includes(q);
        })
      );
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        out = [...out].sort((a, b) => {
          const av = cellValue(a, col);
          const bv = cellValue(b, col);
          let cmp: number;
          if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
          else if (typeof av === "boolean" && typeof bv === "boolean")
            cmp = av === bv ? 0 : av ? 1 : -1;
          else cmp = String(av ?? "").localeCompare(String(bv ?? ""));
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, columns, filter, sortKey, sortDir]);

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  const pad = dense ? "px-2 py-1" : "px-3 py-2";

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={filterPlaceholder}
          className="w-56 rounded-md border border-line bg-panel px-2 py-1 text-sm text-ink outline-none focus:border-brand"
        />
        <span className="text-xs text-ink/50">
          {filtered.length} / {rows.length}
        </span>
      </div>
      <div className="overflow-x-auto rounded-md border border-line">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-ink/5">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => toggleSort(col.key)}
                  className={`${pad} cursor-pointer select-none whitespace-nowrap font-semibold text-ink/70 hover:text-ink`}
                >
                  {col.label}
                  {sortKey === col.key && (
                    <span className="ml-1 text-brand">
                      {sortDir === "asc" ? "▲" : "▼"}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-6 text-center text-ink/40"
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              filtered.map((row, i) => (
                <tr key={i} className="border-t border-line hover:bg-ink/[0.03]">
                  {columns.map((col) => (
                    <td key={col.key} className={`${pad} align-top text-ink/80`}>
                      {col.render
                        ? col.render(row)
                        : formatCell((row as Record<string, unknown>)[col.key])}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatCell(v: unknown): ReactNode {
  if (v === null || v === undefined || v === "") return <span className="text-ink/30">—</span>;
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}
