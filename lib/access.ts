import "server-only";
import { query, getAdminRole } from "./db";
import { quoteIdent, quoteLiteral, assertIdentifier } from "./sql-safety";
import type { PlannedStatement } from "./statements";
import { buildIsolationStatements } from "./isolation";

export type AccessPreset = "read-only" | "read-write" | "full-owner";
export type OwnerModel = "A" | "B";

/**
 * Build a target-database-scoped statement that reassigns every LOCAL object
 * (relations, schemas, routines, domains/types) owned by `sourceRole` to
 * `targetRole`, inside the connected database only.
 *
 * This deliberately REPLACES `REASSIGN OWNED BY ... TO ...`. REASSIGN OWNED is
 * role-scoped: besides local objects it also reassigns SHARED objects — every
 * other database and tablespace owned by the source role, cluster-wide — which
 * would silently hijack ownership of unrelated databases. Database ownership is
 * handled separately by ALTER DATABASE OWNER; this DO block never touches
 * pg_database / pg_tablespace.
 *
 * Object names come from the catalog (safe); the two role names are validated
 * identifiers embedded as SQL string literals and re-quoted as identifiers by
 * format('%I', ...) at execution time.
 */
function reassignLocalObjectsSql(sourceRole: string, targetRole: string): string {
  const src = quoteLiteral(assertIdentifier(sourceRole, "role"));
  const dst = quoteLiteral(assertIdentifier(targetRole, "role"));
  return `DO $portal$
DECLARE
  v_src oid := (SELECT oid FROM pg_roles WHERE rolname = ${src});
  v_dst text := ${dst};
  r record;
BEGIN
  IF v_src IS NULL THEN RETURN; END IF;

  -- Tables, partitioned tables, sequences, views, matviews, foreign tables
  FOR r IN
    SELECT c.relkind AS kind, n.nspname AS ns, c.relname AS nm
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relowner = v_src
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
       AND c.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
  LOOP
    EXECUTE format(
      'ALTER %s %I.%I OWNER TO %I',
      CASE r.kind
        WHEN 'S' THEN 'SEQUENCE'
        WHEN 'v' THEN 'VIEW'
        WHEN 'm' THEN 'MATERIALIZED VIEW'
        WHEN 'f' THEN 'FOREIGN TABLE'
        ELSE 'TABLE'
      END, r.ns, r.nm, v_dst);
  END LOOP;

  -- Schemas
  FOR r IN
    SELECT nspname AS nm
      FROM pg_namespace
     WHERE nspowner = v_src
       AND nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO %I', r.nm, v_dst);
  END LOOP;

  -- Routines (functions and procedures)
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.proowner = v_src
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO %I', r.sig, v_dst);
  END LOOP;

  -- Domains and standalone types (excludes array types and table row-types)
  FOR r IN
    SELECT t.typtype AS kind, t.oid::regtype AS typ
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE t.typowner = v_src
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
       AND (
         t.typtype IN ('d', 'e', 'r')
         OR (t.typtype = 'c' AND EXISTS (
               SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c'))
       )
  LOOP
    EXECUTE format(
      'ALTER %s %s OWNER TO %I',
      CASE WHEN r.kind = 'd' THEN 'DOMAIN' ELSE 'TYPE' END, r.typ, v_dst);
  END LOOP;
END
$portal$;`;
}

export interface GrantParams {
  role: string;
  database: string;
  preset: AccessPreset;
  ownerModel?: OwnerModel;
}

/** Does a role exist? */
export async function roleExists(name: string): Promise<boolean> {
  assertIdentifier(name, "role");
  const rows = await query<{ n: number }>(
    `SELECT 1 AS n FROM pg_roles WHERE rolname = $1`,
    [name]
  );
  return rows.length > 0;
}

/** Does a database exist? */
export async function databaseExists(name: string): Promise<boolean> {
  assertIdentifier(name, "database");
  const rows = await query<{ n: number }>(
    `SELECT 1 AS n FROM pg_database WHERE datname = $1`,
    [name]
  );
  return rows.length > 0;
}

/** Current owner of a database (login/group role name). */
export async function getDatabaseOwner(name: string): Promise<string> {
  assertIdentifier(name, "database");
  const rows = await query<{ owner: string }>(
    `SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1`,
    [name]
  );
  if (rows.length === 0) throw new Error(`Database "${name}" does not exist.`);
  return rows[0].owner;
}

/**
 * Build the ordered statement plan for a GRANT operation, followed by the
 * always-on auto-isolation statements.
 */
export async function buildGrantStatements(
  params: GrantParams
): Promise<PlannedStatement[]> {
  const { role, database, preset } = params;
  const admin = getAdminRole();
  const roleId = quoteIdent(role, "role");
  const dbId = quoteIdent(database, "database");
  const adminId = quoteIdent(admin, "role");

  const statements: PlannedStatement[] = [];

  // Every preset first ensures the role can connect to the target database.
  statements.push({
    sql: `GRANT CONNECT ON DATABASE ${dbId} TO ${roleId};`,
    target: null,
    destructive: false,
    note: `Allows ${role} to connect to ${database}.`,
  });

  if (preset === "read-only" || preset === "read-write") {
    statements.push(
      {
        sql: `GRANT USAGE ON SCHEMA public TO ${roleId};`,
        target: database,
        destructive: false,
      },
      {
        sql: `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${roleId};`,
        target: database,
        destructive: false,
      },
      {
        sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${roleId};`,
        target: database,
        destructive: false,
        note: "Applies to future tables created by the admin role.",
      }
    );
  }

  if (preset === "read-write") {
    statements.push(
      {
        sql: `GRANT INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${roleId};`,
        target: database,
        destructive: false,
      },
      {
        sql: `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${roleId};`,
        target: database,
        destructive: false,
      },
      {
        sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT INSERT, UPDATE, DELETE ON TABLES TO ${roleId};`,
        target: database,
        destructive: false,
        note: "Applies to future tables created by the admin role.",
      },
      {
        sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${roleId};`,
        target: database,
        destructive: false,
        note: "Applies to future sequences created by the admin role.",
      }
    );
  }

  if (preset === "full-owner") {
    const model = params.ownerModel ?? "A";
    if (model === "A") {
      const groupName = `${database}_owners`;
      assertIdentifier(groupName, "group role");
      const groupId = quoteIdent(groupName, "group role");
      const exists = await roleExists(groupName);
      if (!exists) {
        statements.push({
          sql: `CREATE ROLE ${groupId} NOLOGIN;`,
          target: null,
          destructive: false,
          note: `Creates the co-ownership group role "${groupName}".`,
        });
      }
      statements.push(
        {
          sql: `GRANT ${groupId} TO ${roleId};`,
          target: null,
          destructive: false,
          note: `Adds ${role} to "${groupName}".`,
        },
        {
          sql: `GRANT ${groupId} TO ${adminId};`,
          target: null,
          destructive: false,
          note: `Keeps ${admin} in "${groupName}" (co-ownership).`,
        },
        {
          sql: `ALTER DATABASE ${dbId} OWNER TO ${groupId};`,
          target: null,
          destructive: true,
          note: `Transfers database ownership to the group "${groupName}".`,
        },
        {
          sql: `ALTER SCHEMA public OWNER TO ${groupId};`,
          target: database,
          destructive: true,
        },
        {
          sql: reassignLocalObjectsSql(admin, groupName),
          target: database,
          destructive: true,
          note: `Reassigns objects owned by ${admin} INSIDE ${database} only (tables, sequences, schemas, routines, types) to "${groupName}". Never touches other databases.`,
        }
      );
    } else {
      // Model B — direct transfer to the user.
      const currentOwner = await getDatabaseOwner(database);
      statements.push({
        sql: `GRANT ${roleId} TO ${adminId};`,
        target: null,
        destructive: false,
        note: `Required so ${admin} can SET ROLE to ${role} to perform the ownership transfer. You may revoke this membership afterward (see the tradeoff warning).`,
      });
      // If the current owner is not the admin, the admin must be a member of it
      // to reassign that owner's local objects.
      if (currentOwner !== admin) {
        statements.push({
          sql: `GRANT ${quoteIdent(currentOwner, "role")} TO ${adminId};`,
          target: null,
          destructive: false,
          note: `Required so ${admin} can reassign objects currently owned by ${currentOwner}.`,
        });
      }
      statements.push(
        {
          sql: `ALTER DATABASE ${dbId} OWNER TO ${roleId};`,
          target: null,
          destructive: true,
          note: `Transfers database ownership to ${role}.`,
        },
        {
          sql: `ALTER SCHEMA public OWNER TO ${roleId};`,
          target: database,
          destructive: true,
        },
        {
          sql: reassignLocalObjectsSql(currentOwner, role),
          target: database,
          destructive: true,
          note: `Reassigns objects owned by ${currentOwner} INSIDE ${database} only (tables, sequences, schemas, routines, types) to ${role}. Never touches other databases.`,
        }
      );
    }
  }

  // Always-on auto-isolation: lock down PUBLIC CONNECT on every user database.
  const isolation = await buildIsolationStatements({ keepPublicOn: [] });
  statements.push(...isolation);

  return statements;
}

/** Build the ordered statement plan to revoke a role's access to a database. */
export async function buildRevokeStatements(
  role: string,
  database: string
): Promise<PlannedStatement[]> {
  const roleId = quoteIdent(role, "role");
  const dbId = quoteIdent(database, "database");

  return [
    {
      sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM ${roleId};`,
      target: database,
      destructive: true,
      tolerateFailure: true,
    },
    {
      sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM ${roleId};`,
      target: database,
      destructive: true,
      tolerateFailure: true,
    },
    {
      sql: `REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM ${roleId};`,
      target: database,
      destructive: true,
      tolerateFailure: true,
    },
    {
      sql: `REVOKE USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public FROM ${roleId};`,
      target: database,
      destructive: true,
      tolerateFailure: true,
    },
    {
      sql: `REVOKE USAGE ON SCHEMA public FROM ${roleId};`,
      target: database,
      destructive: true,
      tolerateFailure: true,
    },
    {
      sql: `REVOKE CONNECT ON DATABASE ${dbId} FROM ${roleId};`,
      target: null,
      destructive: true,
      tolerateFailure: true,
    },
  ];
}
