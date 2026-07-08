import "server-only";
import type { Client } from "pg";
import { getPool, makeClient } from "./db";
import { redactSql } from "./sql-safety";
import { sanitizeError } from "./errors";
import { logAudit } from "./audit";

/**
 * A single planned SQL statement, produced by feature "plan" builders and run
 * by executeStatements(). `target` decides which connection runs it:
 *   - null  => the maintenance-database pool (cluster-level ops)
 *   - "db"  => a connection opened to that specific database (in-db ops)
 */
export interface PlannedStatement {
  sql: string;
  /** What to store/show (secrets redacted). Defaults to redactSql(sql). */
  display?: string;
  target: string | null;
  destructive: boolean;
  /** If true, a driver error is recorded as a tolerated warning, not a failure. */
  tolerateFailure?: boolean;
  note?: string;
}

export interface StatementResult {
  sql: string; // redacted, safe to display
  target: string; // human label
  status: "success" | "failure" | "tolerated";
  error?: string;
  note?: string;
}

export interface ExecuteContext {
  action: string;
  targetRole?: string | null;
  targetDb?: string | null;
}

export interface ExecuteOutcome {
  ok: boolean;
  results: StatementResult[];
}

function targetLabel(target: string | null): string {
  return target === null ? "postgres (maintenance)" : target;
}

/**
 * Execute a list of planned statements in order. Reuses one connection per
 * target database. On a hard failure execution stops; every attempted statement
 * (success, tolerated, or failure) is recorded to the audit log and returned.
 */
export async function executeStatements(
  statements: PlannedStatement[],
  ctx: ExecuteContext
): Promise<ExecuteOutcome> {
  const results: StatementResult[] = [];
  const clients = new Map<string, Client>();
  let ok = true;

  const runOn = async (target: string | null, sql: string): Promise<void> => {
    if (target === null) {
      await getPool().query(sql);
      return;
    }
    let client = clients.get(target);
    if (!client) {
      client = makeClient(target);
      await client.connect();
      clients.set(target, client);
    }
    await client.query(sql);
  };

  try {
    for (const st of statements) {
      const display = st.display ?? redactSql(st.sql);
      const label = targetLabel(st.target);
      try {
        await runOn(st.target, st.sql);
        results.push({ sql: display, target: label, status: "success", note: st.note });
        await logAudit({
          action: ctx.action,
          targetRole: ctx.targetRole,
          targetDb: ctx.targetDb,
          sql: display,
          status: "success",
        });
      } catch (err) {
        const safe = sanitizeError(err);
        if (st.tolerateFailure) {
          const note = st.note ? `${st.note} (tolerated: ${safe})` : `tolerated: ${safe}`;
          results.push({ sql: display, target: label, status: "tolerated", note });
          await logAudit({
            action: ctx.action,
            targetRole: ctx.targetRole,
            targetDb: ctx.targetDb,
            sql: display,
            status: "success",
            error: `tolerated: ${safe}`,
          });
        } else {
          ok = false;
          results.push({ sql: display, target: label, status: "failure", error: safe });
          await logAudit({
            action: ctx.action,
            targetRole: ctx.targetRole,
            targetDb: ctx.targetDb,
            sql: display,
            status: "failure",
            error: safe,
          });
          break; // stop on first hard failure; partial progress is already logged
        }
      }
    }
  } finally {
    for (const client of clients.values()) {
      await client.end().catch(() => {
        /* ignore */
      });
    }
  }

  return { ok, results };
}

/** Convert planned statements into the client-facing preview shape. */
export function toPreview(statements: PlannedStatement[]) {
  return statements.map((st) => ({
    sql: st.display ?? redactSql(st.sql),
    target: targetLabel(st.target),
    destructive: st.destructive,
    note: st.note ?? null,
  }));
}
