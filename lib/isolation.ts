import "server-only";
import { query } from "./db";
import { quoteIdent } from "./sql-safety";
import type { PlannedStatement } from "./statements";

/**
 * Databases that must NEVER have their PUBLIC CONNECT revoked, because doing so
 * could break the managed platform or the portal itself.
 */
export const PROTECTED_DATABASES = new Set([
  "postgres",
  "template0",
  "template1",
  "azure_sys",
  "azure_maintenance",
]);

/** List non-template, non-protected user databases. */
export async function listUserDatabases(): Promise<string[]> {
  const rows = await query<{ datname: string }>(
    `SELECT datname FROM pg_database
      WHERE datistemplate = false
      ORDER BY datname`
  );
  return rows
    .map((r) => r.datname)
    .filter((name) => !PROTECTED_DATABASES.has(name));
}

/**
 * Auto-isolation: revoke CONNECT ON DATABASE ... FROM PUBLIC for every
 * non-protected user database except those listed in `keepPublicOn`.
 *
 * Revoking PUBLIC does NOT remove explicit per-role CONNECT grants, so a user
 * who was explicitly granted access keeps it. The revoke is idempotent and
 * PostgreSQL only emits a WARNING ("no privileges could be revoked") when there
 * is nothing to revoke — we mark these statements tolerateFailure so that is
 * treated as success.
 */
export async function buildIsolationStatements(opts?: {
  keepPublicOn?: string[];
}): Promise<PlannedStatement[]> {
  const keep = new Set(opts?.keepPublicOn ?? []);
  const dbs = await listUserDatabases();
  return dbs
    .filter((db) => !keep.has(db))
    .map((db) => ({
      sql: `REVOKE CONNECT ON DATABASE ${quoteIdent(db, "database")} FROM PUBLIC;`,
      target: null,
      destructive: true,
      tolerateFailure: true,
      note: `Auto-isolation: removes default PUBLIC connect on "${db}".`,
    }));
}
