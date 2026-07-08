import "server-only";
import { getAdminRole, getServerInfo } from "./db";
import {
  quoteIdent,
  quoteLiteral,
  assertPassword,
  assertIdentifier,
} from "./sql-safety";
import type { PlannedStatement } from "./statements";
import { buildIsolationStatements } from "./isolation";
import { roleExists } from "./access";

/* ------------------------------------------------------------------ */
/* Create role                                                         */
/* ------------------------------------------------------------------ */

export function buildCreateRoleStatements(
  role: string,
  password: string
): PlannedStatement[] {
  assertIdentifier(role, "role");
  assertPassword(password);
  const sql = `CREATE ROLE ${quoteIdent(role, "role")} WITH LOGIN PASSWORD ${quoteLiteral(
    password
  )};`;
  return [
    {
      sql,
      // display omitted -> redactSql() strips the password automatically.
      target: null,
      destructive: false,
      note: `Creates login role ${role}.`,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Create database                                                     */
/* ------------------------------------------------------------------ */

export async function buildCreateDatabaseStatements(
  name: string,
  owner: string
): Promise<PlannedStatement[]> {
  assertIdentifier(name, "database");
  assertIdentifier(owner, "role");
  const admin = getAdminRole();
  const nameId = quoteIdent(name, "database");
  const ownerId = quoteIdent(owner, "role");

  const statements: PlannedStatement[] = [];

  // If the requested owner isn't the admin, the admin must be a member of that
  // role to assign ownership at CREATE time.
  if (owner !== admin) {
    statements.push({
      sql: `GRANT ${ownerId} TO ${quoteIdent(admin, "role")};`,
      target: null,
      destructive: false,
      note: `Required so ${admin} can assign ownership of the new database to ${owner}.`,
    });
  }

  statements.push({
    sql: `CREATE DATABASE ${nameId} OWNER ${ownerId};`,
    target: null,
    destructive: false,
    note: `Creates database ${name} owned by ${owner}.`,
  });

  // Immediately lock down the brand-new database so it isn't PUBLIC-connectable.
  statements.push({
    sql: `REVOKE CONNECT ON DATABASE ${nameId} FROM PUBLIC;`,
    target: null,
    destructive: true,
    tolerateFailure: true,
    note: `Auto-isolation: removes default PUBLIC connect on the new database "${name}".`,
  });

  // Also reassert isolation across other existing databases.
  const isolation = await buildIsolationStatements({ keepPublicOn: [] });
  statements.push(...isolation);

  return statements;
}

/* ------------------------------------------------------------------ */
/* Connection strings shown to a newly-created user                    */
/* ------------------------------------------------------------------ */

export interface ConnectionStrings {
  uri: string;
  keyword: string;
  database: string;
}

/**
 * Escape a value for libpq keyword/value connection strings. Values containing
 * whitespace, single quotes, or backslashes must be single-quoted with `'` and
 * `\` backslash-escaped; otherwise a space would terminate the value.
 */
function libpqValue(value: string): string {
  if (/[\s'\\]/.test(value)) {
    return `'${value.replace(/([\\'])/g, "\\$1")}'`;
  }
  return value;
}

/**
 * Build the URI and libpq keyword/value connection strings a new user would
 * use. If `database` is omitted, a <database> placeholder is used until access
 * is granted. This is returned to the admin once and never persisted.
 */
export function buildConnectionStrings(
  user: string,
  password: string,
  database?: string
): ConnectionStrings {
  const { host, port } = getServerInfo();
  const db = database && database.length > 0 ? database : "<database>";
  const encUser = encodeURIComponent(user);
  const encPw = encodeURIComponent(password);
  const encDb = db === "<database>" ? db : encodeURIComponent(db);

  const uri = `postgresql://${encUser}:${encPw}@${host}:${port}/${encDb}?sslmode=require`;
  const keyword =
    `host=${host} port=${port} dbname=${libpqValue(db)} ` +
    `user=${libpqValue(user)} password=${libpqValue(password)} sslmode=require`;

  return { uri, keyword, database: db };
}

/** Validate that a role name is unused, throwing a friendly error otherwise. */
export async function assertRoleAvailable(role: string): Promise<void> {
  if (await roleExists(role)) {
    throw new Error(`A role named "${role}" already exists.`);
  }
}
