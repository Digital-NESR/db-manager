import "server-only";
import { Pool, Client } from "pg";
import type { PoolClient } from "pg";

/**
 * Server-only PostgreSQL access layer.
 *
 * The admin connection settings (DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME)
 * live ONLY here, on the server. A
 * lazily-created connection pool talks to the `postgres` maintenance database
 * and is reused across invocations. Cluster-level operations (CREATE ROLE,
 * CREATE DATABASE, GRANT/REVOKE CONNECT, role membership, ALTER DATABASE OWNER)
 * run on this pool. Operations that must run *inside* a specific database
 * (schema grants, ALTER DEFAULT PRIVILEGES, ALTER SCHEMA OWNER, database-scoped
 * object-ownership reassignment, schema export) use withDbConnection().
 */

interface BaseConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  maintenanceDatabase: string;
}

// Cache across HMR reloads in dev and across warm serverless invocations.
declare global {
  // eslint-disable-next-line no-var
  var __nesrPortalPool: Pool | undefined;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing required environment variable ${name}. See .env.example.`
    );
  }
  return value;
}

function parseBaseConfig(): BaseConfig {
  // Discrete connection settings. Values are used verbatim (no URL decoding),
  // so passwords may contain any characters without encoding.
  const host = requireEnv("DB_HOST");
  const user = requireEnv("DB_USER");
  const password = requireEnv("DB_PASSWORD");

  const portRaw = process.env.DB_PORT?.trim();
  const port = portRaw ? Number(portRaw) : 5432;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("DB_PORT must be a valid TCP port number (1–65535).");
  }

  const maintenanceDatabase = process.env.DB_NAME?.trim() || "postgres";

  return { user, password, host, port, maintenanceDatabase };
}

/**
 * Azure Database for PostgreSQL requires TLS. `rejectUnauthorized: false`
 * encrypts the connection but does NOT verify the server certificate — the
 * common Azure convenience setting the spec calls for. Tradeoff: a network-path
 * MITM could present any certificate. To harden to full verification
 * (sslmode=verify-full), bundle the Azure/DigiCert root CA and use
 * `{ rejectUnauthorized: true, ca: <pem> }`. See the README SECURITY section.
 */
const AZURE_SSL = { rejectUnauthorized: false } as const;

function poolConfigFor(database: string) {
  const base = parseBaseConfig();
  return {
    user: base.user,
    password: base.password,
    host: base.host,
    port: base.port,
    database,
    ssl: AZURE_SSL,
    // Serverless-friendly sizing: small pool, quick idle release.
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  };
}

/** Lazily create (and reuse) the pool bound to the maintenance database. */
export function getPool(): Pool {
  if (!global.__nesrPortalPool) {
    const base = parseBaseConfig();
    const pool = new Pool(poolConfigFor(base.maintenanceDatabase));
    // Prevent an idle-client error from crashing the server process.
    pool.on("error", (err) => {
      // eslint-disable-next-line no-console
      console.error("Idle pg pool client error:", err.message);
    });
    global.__nesrPortalPool = pool;
  }
  return global.__nesrPortalPool;
}

/** Run a query against the maintenance database pool. */
export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const result = await getPool().query(text, params as never[]);
  return result.rows as T[];
}

/** Build (but do not connect) a raw client bound to a specific database. */
export function makeClient(database: string): Client {
  const cfg = poolConfigFor(database);
  return new Client({
    user: cfg.user,
    password: cfg.password,
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    ssl: cfg.ssl,
    connectionTimeoutMillis: cfg.connectionTimeoutMillis,
  });
}

/**
 * Open a short-lived connection to a *specific* database and run `fn`. The
 * client is always closed afterwards. Use this for statements that must execute
 * connected to the target database.
 */
export async function withDbConnection<T>(
  database: string,
  fn: (client: Client) => Promise<T>
): Promise<T> {
  const client = makeClient(database);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {
      /* ignore close errors */
    });
  }
}

/**
 * Run `fn` with a pooled client from the maintenance pool (for multi-statement
 * cluster-level sequences that should reuse one connection).
 */
export async function withPoolClient<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/**
 * Non-secret server metadata (host / port / maintenance db) for building the
 * connection strings shown to the admin. NEVER returns the password.
 */
export function getServerInfo(): {
  host: string;
  port: number;
  maintenanceDatabase: string;
} {
  const base = parseBaseConfig();
  return {
    host: base.host,
    port: base.port,
    maintenanceDatabase: base.maintenanceDatabase,
  };
}

/** The admin role name from DB_USER (e.g. nesr_scadmin). */
export function getAdminRole(): string {
  return parseBaseConfig().user;
}
