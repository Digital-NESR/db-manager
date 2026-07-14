import "server-only";
import { query, getAdminRole, withDbConnection } from "./db";
import { quoteIdent, quoteLiteral, assertIdentifier } from "./sql-safety";
import { UserError } from "./errors";
import type { PlannedStatement } from "./statements";
import { buildIsolationStatements } from "./isolation";

export type AccessPreset =
  | "read-only"
  | "read-write"
  | "full-owner"
  | "developer-team";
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
 *
 * Robustness:
 *  - Column-owned sequences (SERIAL / IDENTITY / ALTER SEQUENCE OWNED BY) are
 *    SKIPPED: PostgreSQL forbids changing their owner directly ("cannot change
 *    owner of sequence ... because it is required by table ...") and instead
 *    reassigns them automatically when their owning table's owner changes.
 *  - Each ALTER runs in its own sub-block: a genuine permission failure
 *    (insufficient_privilege) is re-raised so the operation stops loudly, but
 *    any other "can't reassign this object" case (e.g. extension-owned) is
 *    skipped with a WARNING so one odd object can't abort the whole conversion.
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

  -- Tables, partitioned tables, standalone sequences, views, matviews, foreign tables.
  -- Column-owned sequences are excluded; their owner follows their table.
  FOR r IN
    SELECT c.relkind AS kind, n.nspname AS ns, c.relname AS nm
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relowner = v_src
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
       AND c.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
       AND NOT (
         c.relkind = 'S'
         AND EXISTS (
           SELECT 1 FROM pg_depend dep
            WHERE dep.classid = 'pg_class'::regclass
              AND dep.objid = c.oid
              AND dep.refclassid = 'pg_class'::regclass
              AND dep.refobjsubid > 0
              AND dep.deptype IN ('a', 'i')
         )
       )
  LOOP
    BEGIN
      EXECUTE format(
        'ALTER %s %I.%I OWNER TO %I',
        CASE r.kind
          WHEN 'S' THEN 'SEQUENCE'
          WHEN 'v' THEN 'VIEW'
          WHEN 'm' THEN 'MATERIALIZED VIEW'
          WHEN 'f' THEN 'FOREIGN TABLE'
          ELSE 'TABLE'
        END, r.ns, r.nm, v_dst);
    EXCEPTION
      WHEN insufficient_privilege THEN RAISE;
      WHEN OTHERS THEN RAISE WARNING 'skipped relation %.% (%): %', r.ns, r.nm, r.kind, SQLERRM;
    END;
  END LOOP;

  -- Schemas
  FOR r IN
    SELECT nspname AS nm
      FROM pg_namespace
     WHERE nspowner = v_src
       AND nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    BEGIN
      EXECUTE format('ALTER SCHEMA %I OWNER TO %I', r.nm, v_dst);
    EXCEPTION
      WHEN insufficient_privilege THEN RAISE;
      WHEN OTHERS THEN RAISE WARNING 'skipped schema %: %', r.nm, SQLERRM;
    END;
  END LOOP;

  -- Routines (functions and procedures)
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.proowner = v_src
       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    BEGIN
      EXECUTE format('ALTER ROUTINE %s OWNER TO %I', r.sig, v_dst);
    EXCEPTION
      WHEN insufficient_privilege THEN RAISE;
      WHEN OTHERS THEN RAISE WARNING 'skipped routine %: %', r.sig, SQLERRM;
    END;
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
    BEGIN
      EXECUTE format(
        'ALTER %s %s OWNER TO %I',
        CASE WHEN r.kind = 'd' THEN 'DOMAIN' ELSE 'TYPE' END, r.typ, v_dst);
    EXCEPTION
      WHEN insufficient_privilege THEN RAISE;
      WHEN OTHERS THEN RAISE WARNING 'skipped type %: %', r.typ, SQLERRM;
    END;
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
  if (preset === "developer-team") {
    // Handled by buildTeamGrantStatements (different return shape).
    throw new Error("developer-team preset must use buildTeamGrantStatements().");
  }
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

/* ================================================================== */
/* Developer "team group" model (shared full control of a database)   */
/* ================================================================== */

export interface TeamPlan {
  statements: PlannedStatement[];
  warnings: string[];
}

interface LocalOwner {
  rolname: string;
  is_super: boolean;
  admin_inherits: boolean;
}

/** Derive + validate the per-database team group role name (<db>_team). */
export function teamGroupName(database: string): string {
  const name = `${database}_team`;
  try {
    assertIdentifier(name, "team group role");
  } catch {
    throw new UserError(
      `Cannot derive a team group role for "${database}" — the name "${name}" exceeds the 63-character identifier limit. Use a shorter database name.`
    );
  }
  return name;
}

/** True if the admin already inherits the privileges of `role`. */
async function adminInheritsRole(role: string): Promise<boolean> {
  const admin = getAdminRole();
  if (role === admin) return true;
  const rows = await query<{ h: boolean }>(
    `SELECT pg_has_role($1::name, $2::name, 'USAGE') AS h`,
    [admin, role]
  );
  return rows[0]?.h === true;
}

/** True if `role` is a superuser. */
async function isSuperuser(role: string): Promise<boolean> {
  const rows = await query<{ s: boolean }>(
    `SELECT rolsuper AS s FROM pg_roles WHERE rolname = $1`,
    [role]
  );
  return rows[0]?.s === true;
}

/**
 * Owner (role name) of schema public in `database`, or null. Uses
 * pg_get_userbyid (unquoted) — NOT regrole::text, which quote_identifier()s
 * mixed-case names and would break the equality check in the conversion gate.
 */
async function getPublicSchemaOwner(database: string): Promise<string | null> {
  assertIdentifier(database, "database");
  return withDbConnection(database, async (client) => {
    const r = await client.query<{ owner: string }>(
      `SELECT pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname = 'public'`
    );
    return r.rows[0]?.owner ?? null;
  });
}

/** Distinct owners of local (non-system-schema) objects in `database`. */
async function listLocalObjectOwners(database: string): Promise<LocalOwner[]> {
  assertIdentifier(database, "database");
  const admin = getAdminRole();
  return withDbConnection(database, async (client) => {
    const r = await client.query<LocalOwner>(
      `SELECT o.rolname,
              o.rolsuper AS is_super,
              pg_has_role($1::name, o.rolname, 'USAGE') AS admin_inherits
         FROM (
           SELECT c.relowner AS oid
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
              AND c.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
           UNION
           SELECT nspowner FROM pg_namespace
            WHERE nspname NOT IN ('pg_catalog', 'information_schema')
           UNION
           SELECT p.proowner FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
           UNION
           SELECT t.typowner FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         ) src
         JOIN pg_roles o ON o.oid = src.oid
        WHERE o.rolname NOT LIKE 'pg\\_%'`,
      [admin]
    );
    return r.rows;
  });
}

/** Non-system, non-public schema names in `database`. */
async function listNonPublicSchemas(database: string): Promise<string[]> {
  assertIdentifier(database, "database");
  return withDbConnection(database, async (client) => {
    const r = await client.query<{ nspname: string }>(
      `SELECT nspname FROM pg_namespace
        WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
          AND nspname NOT LIKE 'pg\\_%'`
    );
    return r.rows.map((x) => x.nspname);
  });
}

/**
 * In-db grants that let the team group receive ownership of objects in every
 * schema (a new owner must hold CREATE on an object's schema). Tolerated, since
 * an individual schema may be un-grantable; the reassignment surfaces the real
 * failure if so.
 */
async function schemaCreateGrants(
  database: string,
  groupId: string
): Promise<PlannedStatement[]> {
  const out: PlannedStatement[] = [
    {
      sql: `GRANT USAGE, CREATE ON SCHEMA public TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
    },
  ];
  for (const s of await listNonPublicSchemas(database)) {
    out.push({
      sql: `GRANT USAGE, CREATE ON SCHEMA ${quoteIdent(s, "schema")} TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
      note: `Lets the team take ownership of objects in schema "${s}".`,
    });
  }
  return out;
}

/** Cluster-level membership grants so the admin can reassign each owner's objects. */
function ownerMembershipGrants(
  ownersNeedingGrant: string[],
  adminId: string
): PlannedStatement[] {
  return ownersNeedingGrant.map((o) => ({
    sql: `GRANT ${quoteIdent(o, "role")} TO ${adminId};`,
    target: null,
    destructive: false,
    note: `Lets ${getAdminRole()} reassign objects owned by ${o} (needs ADMIN OPTION on ${o} on PostgreSQL 16+).`,
  }));
}

/** In-db statements that make the team group own the schema(s) + existing objects. */
async function conversionStatements(
  database: string,
  group: string,
  groupId: string,
  admin: string
): Promise<{ statements: PlannedStatement[]; warnings: string[]; grants: PlannedStatement[] }> {
  const warnings: string[] = [];
  const statements: PlannedStatement[] = [];
  const adminId = quoteIdent(admin, "role");

  const dbOwner = await getDatabaseOwner(database);
  if (dbOwner !== admin && (await isSuperuser(dbOwner))) {
    throw new UserError(
      `Database "${database}" is owned by superuser role "${dbOwner}"; a non-superuser admin cannot convert it to a team-owned database. Change the owner first.`
    );
  }

  const owners = await listLocalObjectOwners(database);
  const superOwned = owners.filter((o) => o.is_super).map((o) => o.rolname);
  if (superOwned.length > 0) {
    warnings.push(
      `Objects owned by superuser role(s) ${superOwned.join(", ")} cannot be reassigned and will keep their owner; the team still receives data access via the ON ALL TABLES grant.`
    );
  }

  // Cluster-level: memberships the admin needs (dbOwner + each non-super, not-yet-inherited owner).
  const needGrant = new Set<string>();
  if (dbOwner !== admin && !(await adminInheritsRole(dbOwner))) needGrant.add(dbOwner);
  for (const o of owners) {
    if (o.rolname === admin || o.rolname === group) continue;
    if (o.is_super || o.admin_inherits) continue;
    needGrant.add(o.rolname);
  }
  const grants = ownerMembershipGrants([...needGrant], adminId);

  // Cluster-level: the group must be able to own the schema + create objects.
  grants.push({
    sql: `GRANT CREATE ON DATABASE ${quoteIdent(database, "database")} TO ${groupId};`,
    target: null,
    destructive: false,
    note: `Lets the team own schema public and create schemas/objects.`,
  });

  // In-db: ensure CREATE on every schema, take ownership, then reassign objects.
  statements.push(...(await schemaCreateGrants(database, groupId)));
  statements.push({
    sql: `ALTER SCHEMA public OWNER TO ${groupId};`,
    target: database,
    destructive: true,
    note: `The team group owns schema public.`,
  });

  // Reassign every existing local object (admin + each non-super owner) to the group.
  const sources = [
    admin,
    ...owners
      .filter((o) => !o.is_super && o.rolname !== group && o.rolname !== admin)
      .map((o) => o.rolname),
  ];
  for (const src of sources) {
    statements.push({
      sql: reassignLocalObjectsSql(src, group),
      target: database,
      destructive: true,
      note: `Reassigns objects owned by ${src} INSIDE ${database} only to the team "${group}". Never touches other databases.`,
    });
  }

  // Safety net + admin default privileges for future admin-created objects.
  statements.push(
    {
      sql: `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
    },
    {
      sql: `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
    },
    {
      sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
      note: `Future tables created by ${admin} are shared with the team.`,
    },
    {
      sql: `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${groupId};`,
      target: database,
      destructive: false,
      tolerateFailure: true,
    }
  );

  return { statements, warnings, grants };
}

/**
 * Grant a user shared-team developer access to a database. On first use for a
 * DB it converts the DB to team ownership (group owns schema + existing objects);
 * afterwards, adding a user is just a membership grant.
 */
export async function buildTeamGrantStatements(
  user: string,
  database: string
): Promise<TeamPlan> {
  const admin = getAdminRole();
  const group = teamGroupName(database);
  const userId = quoteIdent(user, "role");
  const dbId = quoteIdent(database, "database");
  const adminId = quoteIdent(admin, "role");
  const groupId = quoteIdent(group, "group role");

  const warnings: string[] = [];
  const cluster: PlannedStatement[] = [];
  const inDb: PlannedStatement[] = [];

  const groupExists = await roleExists(group);
  const converted = groupExists && (await getPublicSchemaOwner(database)) === group;

  if (!groupExists) {
    cluster.push({
      sql: `CREATE ROLE ${groupId} NOLOGIN;`,
      target: null,
      destructive: false,
      note: `Creates the shared team group "${group}".`,
    });
  }
  cluster.push(
    {
      sql: `GRANT ${groupId} TO ${adminId};`,
      target: null,
      destructive: false,
      note: `Keeps ${admin} in the team (retains full control).`,
    },
    {
      sql: `GRANT CONNECT ON DATABASE ${dbId} TO ${groupId};`,
      target: null,
      destructive: false,
      note: `Team members inherit CONNECT to ${database}.`,
    },
    {
      sql: `GRANT ${groupId} TO ${userId};`,
      target: null,
      destructive: false,
      note: `Adds ${user} to the team — full access to every team-owned table + CREATE.`,
    }
  );
  if (user !== admin) {
    cluster.push({
      sql: `GRANT ${userId} TO ${adminId};`,
      target: null,
      destructive: false,
      tolerateFailure: true,
      note: `Lets ${admin} configure default privileges for ${user}'s future tables.`,
    });
  }

  if (!converted) {
    const conv = await conversionStatements(database, group, groupId, admin);
    cluster.push(...conv.grants);
    inDb.push(...conv.statements);
    warnings.push(...conv.warnings);
    warnings.push(
      `First-time setup for "${database}" reassigns ownership of all existing objects to the team. If ${admin} lacks ADMIN OPTION on a pre-existing owner (PostgreSQL 16+), that GRANT fails before anything destructive runs — have it granted out-of-band and retry.`
    );
  } else {
    warnings.push(`"${database}" is already team-owned — this just adds ${user} to the team.`);
  }

  // Best-effort: future tables the user creates share data access with the team.
  if (user !== admin) {
    inDb.push(
      {
        sql: `ALTER DEFAULT PRIVILEGES FOR ROLE ${userId} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${groupId};`,
        target: database,
        destructive: false,
        tolerateFailure: true,
        note: `Future tables ${user} creates share data access with the team.`,
      },
      {
        sql: `ALTER DEFAULT PRIVILEGES FOR ROLE ${userId} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${groupId};`,
        target: database,
        destructive: false,
        tolerateFailure: true,
      }
    );
  }

  warnings.push(
    `Tables a member creates later are owned by that member; teammates get data access automatically, but shared ALTER/DROP needs "Re-sync ownership to team" (or the member running SET ROLE "${group}").`
  );

  // Cluster statements first, then in-db, then always-on auto-isolation.
  const isolation = await buildIsolationStatements({ keepPublicOn: [] });
  return { statements: [...cluster, ...inDb, ...isolation], warnings };
}

/** Remove a user's team access to a database (revoke group membership). */
export async function buildTeamRevokeStatements(
  user: string,
  database: string
): Promise<PlannedStatement[]> {
  const group = teamGroupName(database);
  if (!(await roleExists(group))) return [];
  const userId = quoteIdent(user, "role");
  const groupId = quoteIdent(group, "group role");
  return [
    {
      sql: `REVOKE ${groupId} FROM ${userId};`,
      target: null,
      destructive: true,
      tolerateFailure: true,
      note: `Removes ${user} from the team — strips inherited access to ${database}.`,
    },
  ];
}

/** Re-sync: pull all current object owners' objects back under the team group. */
export async function buildTeamResyncStatements(database: string): Promise<TeamPlan> {
  const admin = getAdminRole();
  const group = teamGroupName(database);
  if (!(await roleExists(group))) {
    throw new UserError(
      `No team group exists for "${database}" yet. Grant "Developer (team)" access first.`
    );
  }
  const groupId = quoteIdent(group, "group role");
  const adminId = quoteIdent(admin, "role");
  const owners = await listLocalObjectOwners(database);
  const warnings: string[] = [];

  const superOwned = owners.filter((o) => o.is_super).map((o) => o.rolname);
  if (superOwned.length > 0) {
    warnings.push(
      `Objects owned by superuser role(s) ${superOwned.join(", ")} cannot be reassigned and will be skipped.`
    );
  }

  const needGrant = new Set<string>();
  for (const o of owners) {
    if (o.rolname === admin || o.rolname === group) continue;
    if (o.is_super || o.admin_inherits) continue;
    needGrant.add(o.rolname);
  }
  const statements: PlannedStatement[] = ownerMembershipGrants([...needGrant], adminId);

  // The group must hold CREATE on the database + each schema to receive
  // ownership of objects in member-created (non-public) schemas.
  statements.push({
    sql: `GRANT CREATE ON DATABASE ${quoteIdent(database, "database")} TO ${groupId};`,
    target: null,
    destructive: false,
    tolerateFailure: true,
    note: `Lets the team own schemas created since the last sync.`,
  });
  statements.push(...(await schemaCreateGrants(database, groupId)));

  const sources = [
    admin,
    ...owners
      .filter((o) => !o.is_super && o.rolname !== group && o.rolname !== admin)
      .map((o) => o.rolname),
  ];
  for (const src of sources) {
    statements.push({
      sql: reassignLocalObjectsSql(src, group),
      target: database,
      destructive: true,
      note: `Re-sync: reassigns ${src}'s objects in ${database} to the team "${group}".`,
    });
  }
  warnings.push(
    `Re-sync reassigns every current object owner's tables in "${database}" to the team. Objects already team-owned are left untouched (no-op).`
  );
  return { statements, warnings };
}

/** Change ONLY a database's owner (no schema/object reassignment). */
export async function buildDatabaseOwnerStatements(
  database: string,
  newOwner: string
): Promise<PlannedStatement[]> {
  const admin = getAdminRole();
  assertIdentifier(newOwner, "role");
  const currentOwner = await getDatabaseOwner(database);
  if (currentOwner === newOwner) return [];

  const adminId = quoteIdent(admin, "role");
  const dbId = quoteIdent(database, "database");
  const statements: PlannedStatement[] = [];

  if (newOwner !== admin && !(await adminInheritsRole(newOwner))) {
    statements.push({
      sql: `GRANT ${quoteIdent(newOwner, "role")} TO ${adminId};`,
      target: null,
      destructive: false,
      note: `Lets ${admin} set the owner to ${newOwner} (needs ADMIN OPTION on ${newOwner} on PostgreSQL 16+).`,
    });
  }
  if (currentOwner !== admin && !(await adminInheritsRole(currentOwner))) {
    statements.push({
      sql: `GRANT ${quoteIdent(currentOwner, "role")} TO ${adminId};`,
      target: null,
      destructive: false,
      note: `Lets ${admin} act as the current owner ${currentOwner} to transfer the database.`,
    });
  }
  statements.push({
    sql: `ALTER DATABASE ${dbId} OWNER TO ${quoteIdent(newOwner, "role")};`,
    target: null,
    destructive: true,
    note: `Transfers database ownership (database only) to ${newOwner}.`,
  });
  return statements;
}
