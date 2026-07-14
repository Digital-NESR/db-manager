import "server-only";
import { query, withDbConnection } from "./db";
import { assertIdentifier } from "./sql-safety";

/* ------------------------------------------------------------------ */
/* Dashboard — cluster-level overview                                  */
/* ------------------------------------------------------------------ */

export interface LoginRole {
  rolname: string;
  rolcanlogin: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolsuper: boolean;
  rolinherit: boolean;
}

export interface DatabaseInfo {
  name: string;
  owner: string;
  public_connect: boolean;
}

export interface Membership {
  group_role: string;
  member: string;
  admin_option: boolean;
}

export async function listLoginRoles(): Promise<LoginRole[]> {
  return query<LoginRole>(
    `SELECT rolname, rolcanlogin, rolcreatedb, rolcreaterole, rolsuper, rolinherit
       FROM pg_roles
      WHERE rolcanlogin = true
      ORDER BY rolname`
  );
}

/** All role names (login + group), for form dropdowns. */
export async function listAllRoleNames(): Promise<string[]> {
  const rows = await query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles ORDER BY rolname`
  );
  return rows.map((r) => r.rolname);
}

export async function listDatabases(): Promise<DatabaseInfo[]> {
  return query<DatabaseInfo>(
    `SELECT d.datname AS name,
            pg_get_userbyid(d.datdba) AS owner,
            has_database_privilege('public', d.datname, 'CONNECT') AS public_connect
       FROM pg_database d
      WHERE d.datistemplate = false
      ORDER BY d.datname`
  );
}

export async function listMemberships(): Promise<Membership[]> {
  return query<Membership>(
    `SELECT g.rolname AS group_role,
            m.rolname AS member,
            am.admin_option
       FROM pg_auth_members am
       JOIN pg_roles g ON g.oid = am.roleid
       JOIN pg_roles m ON m.oid = am.member
      ORDER BY g.rolname, m.rolname`
  );
}

export interface DashboardData {
  loginRoles: LoginRole[];
  databases: DatabaseInfo[];
  memberships: Membership[];
}

export async function getDashboardData(): Promise<DashboardData> {
  const [loginRoles, databases, memberships] = await Promise.all([
    listLoginRoles(),
    listDatabases(),
    listMemberships(),
  ]);
  return { loginRoles, databases, memberships };
}

/* ------------------------------------------------------------------ */
/* Per-database drill-down (runs connected to the target database)     */
/* ------------------------------------------------------------------ */

export interface TableOwner {
  schemaname: string;
  tablename: string;
  tableowner: string;
}

export interface TableGrant {
  grantee: string;
  table_schema: string;
  table_name: string;
  privilege_type: string;
}

export interface SchemaPrivilege {
  grantee: string;
  usage: boolean;
  create: boolean;
}

export interface DbConnectPrivilege {
  grantee: string;
  can_connect: boolean;
}

export interface DrilldownData {
  database: string;
  tables: TableOwner[];
  grants: TableGrant[];
  schemaPrivileges: SchemaPrivilege[];
  connectPrivileges: DbConnectPrivilege[];
}

export async function getDrilldownData(database: string): Promise<DrilldownData> {
  assertIdentifier(database, "database");
  return withDbConnection(database, async (client) => {
    const tables = await client.query<TableOwner>(
      `SELECT schemaname, tablename, tableowner
         FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY schemaname, tablename`
    );
    const grants = await client.query<TableGrant>(
      `SELECT grantee, table_schema, table_name, privilege_type
         FROM information_schema.role_table_grants
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name, grantee, privilege_type`
    );
    const schemaPrivileges = await client.query<SchemaPrivilege>(
      `SELECT r.rolname AS grantee,
              has_schema_privilege(r.rolname, 'public', 'USAGE')  AS usage,
              has_schema_privilege(r.rolname, 'public', 'CREATE') AS create
         FROM pg_roles r
        WHERE r.rolcanlogin = true
        ORDER BY r.rolname`
    );
    const connectPrivileges = await client.query<DbConnectPrivilege>(
      `SELECT r.rolname AS grantee,
              has_database_privilege(r.rolname, current_database(), 'CONNECT') AS can_connect
         FROM pg_roles r
        WHERE r.rolcanlogin = true
        ORDER BY r.rolname`
    );
    return {
      database,
      tables: tables.rows,
      grants: grants.rows,
      schemaPrivileges: schemaPrivileges.rows,
      connectPrivileges: connectPrivileges.rows,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Schema export (runs connected to the target database)               */
/* ------------------------------------------------------------------ */

export interface ColumnRow {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  character_maximum_length: number | null;
  is_nullable: string;
  column_default: string | null;
}

export interface ConstraintRow {
  table_schema: string;
  table_name: string;
  constraint_name: string;
  constraint_type: string;
  column_name: string | null;
}

export interface SchemaExport {
  database: string;
  columns: ColumnRow[];
  constraints: ConstraintRow[];
}

/* ------------------------------------------------------------------ */
/* Access matrix — which login users can reach which databases         */
/* ------------------------------------------------------------------ */

export type AccessLevel = "owner" | "team" | "connect" | "none";

export interface AccessMatrixRow {
  role: string;
  /** database name -> access level */
  access: Record<string, AccessLevel>;
  /** number of databases this user can reach (level !== none) */
  count: number;
}

export interface AccessMatrix {
  databases: string[];
  rows: AccessMatrixRow[];
}

/**
 * Build a login-user × database access matrix at the cluster level. For each
 * pair it reports the strongest relationship:
 *   owner   — the user is (or is a member of) the database owner
 *   team    — the user is a member of the database's "<db>_team" group
 *   connect — the user otherwise holds CONNECT (directly or inherited)
 *   none    — no access
 * has_database_privilege / pg_has_role both account for role membership, so
 * access granted via group roles is reflected correctly.
 */
export async function getAccessMatrix(): Promise<AccessMatrix> {
  const raw = await query<{
    role: string;
    db: string;
    can_connect: boolean;
    is_owner: boolean;
    is_team: boolean;
  }>(
    `SELECT r.rolname AS role,
            d.datname AS db,
            has_database_privilege(r.oid, d.oid, 'CONNECT') AS can_connect,
            pg_has_role(r.oid, d.datdba, 'USAGE') AS is_owner,
            EXISTS (
              SELECT 1 FROM pg_roles g
               WHERE g.rolname = d.datname || '_team'
                 AND pg_has_role(r.oid, g.oid, 'USAGE')
            ) AS is_team
       FROM pg_roles r
       CROSS JOIN pg_database d
      WHERE r.rolcanlogin = true
        AND d.datistemplate = false
      ORDER BY r.rolname, d.datname`
  );

  const dbSet = new Set<string>();
  const rowMap = new Map<string, Record<string, AccessLevel>>();
  for (const x of raw) {
    dbSet.add(x.db);
    let acc = rowMap.get(x.role);
    if (!acc) {
      acc = {};
      rowMap.set(x.role, acc);
    }
    acc[x.db] = x.is_owner
      ? "owner"
      : x.is_team
        ? "team"
        : x.can_connect
          ? "connect"
          : "none";
  }

  const databases = [...dbSet].sort((a, b) => a.localeCompare(b));
  const rows: AccessMatrixRow[] = [...rowMap.entries()]
    .map(([role, access]) => ({
      role,
      access,
      count: Object.values(access).filter((l) => l !== "none").length,
    }))
    .sort((a, b) => a.role.localeCompare(b.role));

  return { databases, rows };
}

/** Tables (+ owners) in a database, excluding system schemas. */
export async function listTableOwners(database: string): Promise<TableOwner[]> {
  assertIdentifier(database, "database");
  return withDbConnection(database, async (client) => {
    const r = await client.query<TableOwner>(
      `SELECT schemaname, tablename, tableowner
         FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY schemaname, tablename`
    );
    return r.rows;
  });
}

export async function getSchemaExport(database: string): Promise<SchemaExport> {
  assertIdentifier(database, "database");
  return withDbConnection(database, async (client) => {
    const columns = await client.query<ColumnRow>(
      `SELECT table_schema, table_name, column_name, data_type,
              character_maximum_length, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name, ordinal_position`
    );
    const constraints = await client.query<ConstraintRow>(
      `SELECT tc.table_schema, tc.table_name, tc.constraint_name,
              tc.constraint_type, kcu.column_name
         FROM information_schema.table_constraints tc
         LEFT JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
               AND tc.constraint_schema = kcu.constraint_schema
        WHERE tc.table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY tc.table_schema, tc.table_name, tc.constraint_name,
                 kcu.ordinal_position`
    );
    return { database, columns: columns.rows, constraints: constraints.rows };
  });
}
