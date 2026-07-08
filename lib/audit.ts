import "server-only";
import { getPool, query } from "./db";
import { redactSql } from "./sql-safety";
import { sanitizeError } from "./errors";

/**
 * Persistent audit log. Lives in the `postgres` maintenance database in a
 * dedicated schema (portal_admin). Every mutating action writes one row per
 * executed SQL statement. Secrets are redacted from sql_executed and errors are
 * sanitized before storage.
 */

export const AUDIT_SCHEMA = "portal_admin";
export const AUDIT_TABLE = "portal_admin.audit_log";

export type AuditStatus = "success" | "failure";

export interface AuditEntry {
  action: string;
  targetRole?: string | null;
  targetDb?: string | null;
  sql: string;
  status: AuditStatus;
  error?: string | null;
}

export interface AuditRow {
  id: string;
  action: string;
  target_role: string | null;
  target_db: string | null;
  sql_executed: string;
  status: string;
  error: string | null;
  created_at: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __nesrAuditReady: boolean | undefined;
}

/** Idempotently ensure the audit schema + table exist. Runs once per instance. */
export async function ensureAuditTable(): Promise<void> {
  if (global.__nesrAuditReady) return;
  const client = await getPool().connect();
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${AUDIT_SCHEMA};`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${AUDIT_TABLE} (
        id bigserial PRIMARY KEY,
        action text NOT NULL,
        target_role text,
        target_db text,
        sql_executed text,
        status text NOT NULL,
        error text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    global.__nesrAuditReady = true;
  } finally {
    client.release();
  }
}

/** Write a single audit row. Best-effort: never throws to the caller. */
export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    await ensureAuditTable();
    await query(
      `INSERT INTO ${AUDIT_TABLE}
         (action, target_role, target_db, sql_executed, status, error)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        entry.action,
        entry.targetRole ?? null,
        entry.targetDb ?? null,
        redactSql(entry.sql),
        entry.status,
        entry.error ? sanitizeError(entry.error) : null,
      ]
    );
  } catch (err) {
    // Auditing must not mask or break the primary action; log server-side only.
    // eslint-disable-next-line no-console
    console.error("Failed to write audit row:", sanitizeError(err));
  }
}

export interface AuditFilter {
  action?: string;
  from?: string; // ISO date (inclusive)
  to?: string; // ISO date (inclusive)
  limit?: number;
}

/** Read audit rows, newest first, with optional filtering. */
export async function readAuditLog(filter: AuditFilter = {}): Promise<AuditRow[]> {
  await ensureAuditTable();
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filter.action) {
    params.push(filter.action);
    clauses.push(`action = $${params.length}`);
  }
  if (filter.from) {
    params.push(filter.from);
    clauses.push(`created_at >= $${params.length}`);
  }
  if (filter.to) {
    params.push(filter.to);
    // inclusive end-of-day
    clauses.push(`created_at < ($${params.length}::date + interval '1 day')`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(Math.max(filter.limit ?? 500, 1), 2000);
  params.push(limit);

  return query<AuditRow>(
    `SELECT id::text, action, target_role, target_db, sql_executed, status, error,
            to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SSOF') AS created_at
       FROM ${AUDIT_TABLE}
       ${where}
       ORDER BY id DESC
       LIMIT $${params.length}`,
    params
  );
}

/** Distinct action values for the audit filter dropdown. */
export async function listAuditActions(): Promise<string[]> {
  await ensureAuditTable();
  const rows = await query<{ action: string }>(
    `SELECT DISTINCT action FROM ${AUDIT_TABLE} ORDER BY action`
  );
  return rows.map((r) => r.action);
}
