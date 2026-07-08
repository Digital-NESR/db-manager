# NESR Postgres Admin Portal

A self-hosted, single-admin database administration portal for **Azure Database
for PostgreSQL (Flexible Server)**. Built with Next.js (App Router) + TypeScript
and deployable to Vercel. It lets one administrator manage PostgreSQL roles,
database access, and ownership through a clean UI — without pgAdmin or hand-written
SQL — while **the database admin credentials never leave the server**.

---

## Contents

- [Features](#features)
- [Security architecture](#security-architecture)
- [Tech stack](#tech-stack)
- [Environment variables](#environment-variables)
- [Run locally](#run-locally)
- [Deploy to Vercel](#deploy-to-vercel)
- [How auto-isolation works](#how-auto-isolation-works)
- [Audit log](#audit-log)
- [Notes on the non-superuser admin](#notes-on-the-non-superuser-admin)
- [Troubleshooting](#troubleshooting)

---

## Features

1. **Dashboard — “who has access to what.”** Read-only overview of login roles
   (`pg_roles`), databases and owners (`pg_database` / `pg_get_userbyid`), and
   group memberships (`pg_auth_members`). Click any database to drill down into
   its tables and owners (`pg_tables`), a **table privilege matrix**
   (`information_schema.role_table_grants`), schema-level USAGE/CREATE, and
   database-level CONNECT.
2. **Create a role.** Role name + password, with a crypto-strong client-side
   password generator and a manual override. The generated password is shown
   **once** and the new user’s connection string is produced in both URI and
   libpq keyword/value formats (`sslmode=require`).
3. **Grant / revoke access (preset-driven).** `Read-only`, `Read-write`, and
   `Full-owner`. Full-owner offers a clearly-explained choice between
   **(A) group-role co-ownership** (recommended default) and **(B) direct
   ownership transfer**. Every grant also runs **auto-isolation**. Revoke is the
   reverse and is confirmed before running.
4. **Create a database.** Optional owner (defaults to the admin role). The new
   database is immediately isolated (PUBLIC CONNECT revoked).
5. **Schema export.** Per-database columns and constraints from
   `information_schema`, shown as sortable/filterable tables, downloadable as
   **.xlsx** (two sheets) or **.csv**.
6. **Audit log.** Every mutating action is persisted to
   `portal_admin.audit_log` (action, target role/db, exact SQL, status, error,
   timestamp). Browse it newest-first with filters.

Every mutating action shows an on-screen result panel with the exact SQL that
ran (copyable), and every destructive action requires a confirmation dialog that
lists the SQL and targets first.

---

## Security architecture

- **Admin DB credentials never reach the browser.** The `DB_*` settings are read
  only in server code (route handlers / server components). No secret is ever
  prefixed with `NEXT_PUBLIC_`.
- **All DB access is server-side.** The React client only calls the portal’s own
  API routes; it never opens a database connection. `pg` and `exceljs` are marked
  as server-external packages so they never enter a client bundle.
- **Connection pooling.** A single lazily-created `pg.Pool` (with
  `ssl: { rejectUnauthorized: false }`, the standard Azure setting) is reused
  across invocations. Short-lived clients are opened only when a statement must
  run *inside* a specific database.
- **TLS note (accepted tradeoff).** `rejectUnauthorized: false` encrypts traffic
  but does not verify the server certificate, so a network-path MITM is
  theoretically possible. This is the conventional Azure configuration. To harden
  to full verification (`sslmode=verify-full`), bundle the Azure/DigiCert root CA
  and set `ssl: { rejectUnauthorized: true, ca: <pem> }` in `lib/db.ts`.
- **Portal auth.** A single password (`ADMIN_PORTAL_PASSWORD`) is checked
  server-side with a constant-time comparison and a basic brute-force throttle.
  On success an **httpOnly, secure, signed** session cookie (iron-session) is set
  for 12 hours. Every page (except `/login`) and every API route verifies the
  session server-side; unauthenticated API requests get `401`.
- **SQL safety.** Identifiers (role/db/schema names) are validated against
  `^[A-Za-z_][A-Za-z0-9_]*$` and double-quoted; they are **never** concatenated
  unvalidated. Passwords in DDL are validated and escaped as SQL string literals.
- **No secret leakage in errors or audit.** Error messages shown to the client
  and stored in the audit log are sanitized (connection URIs / credentials
  stripped), and password literals are redacted from any stored/displayed SQL.

---

## Tech stack

- Next.js 15 (App Router) + React 19 + TypeScript
- [`pg`](https://node-postgres.com/) (node-postgres) — pooled Postgres access
- [`iron-session`](https://github.com/vvo/iron-session) — signed cookie session
- [`exceljs`](https://github.com/exceljs/exceljs) — .xlsx generation
- Tailwind CSS — dense, functional admin UI

---

## Environment variables

Copy `.env.example` to `.env.local` and fill in real values. **None** of these
are `NEXT_PUBLIC_` — they are server-only.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DB_HOST` | yes | Postgres host, e.g. `vm-sc-psql-prd-uaenorth-01.postgres.database.azure.com`. |
| `DB_PORT` | no | TCP port. Defaults to `5432`. |
| `DB_USER` | yes | Admin role, e.g. `nesr_scadmin` (non-superuser with CREATEDB + CREATEROLE). |
| `DB_PASSWORD` | yes | Admin role password. Used verbatim — **do not URL-encode**. |
| `DB_NAME` | no | Maintenance database for cluster-level ops. Defaults to `postgres`. |
| `ADMIN_PORTAL_PASSWORD` | yes | The single password that gates the portal UI. Not a Postgres credential. Use a long random string. |
| `SESSION_SECRET` | yes | Secret used to sign/encrypt the session cookie. **At least 32 characters.** Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |

The database connection is assembled from the discrete `DB_*` settings; there is
no connection-string variable. TLS is always enabled.

---

## Run locally

Requires Node.js 18.18+ (tested on Node 22).

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file and fill in the values
cp .env.example .env.local        # (Windows PowerShell: Copy-Item .env.example .env.local)

# 3. Start the dev server
npm run dev
```

Open http://localhost:3000 and sign in with `ADMIN_PORTAL_PASSWORD`.

Other scripts:

```bash
npm run build       # production build
npm start           # run the production build
npm run typecheck   # TypeScript check only
```

> Your machine (or Vercel) must be able to reach the Azure PostgreSQL server on
> port 5432. Azure PostgreSQL Flexible Server firewall rules must allow the
> connecting IP (for Vercel, that typically means allowing public access with
> the appropriate firewall configuration, or using a private endpoint /
> allowlist strategy your team is comfortable with).

---

## Deploy to Vercel

1. Push this repository to GitHub (you’ll do this yourself).
2. In Vercel, **Add New → Project** and import the repo. Framework preset is
   detected automatically as **Next.js**; no build settings changes are needed.
3. Add the environment variables under **Project → Settings → Environment
   Variables** (Production, and Preview if you use preview deploys):
   - `DB_HOST`, `DB_USER`, `DB_PASSWORD` (required)
   - `DB_PORT`, `DB_NAME` (optional; default to `5432` / `postgres`)
   - `ADMIN_PORTAL_PASSWORD`
   - `SESSION_SECRET`
   Mark them as sensitive. Do **not** prefix with `NEXT_PUBLIC_`.
4. Deploy. Because every page/route is dynamic and server-rendered, nothing hits
   the database at build time.
5. Ensure the Azure PostgreSQL firewall permits connections from Vercel.

To set env vars via the Vercel CLI instead:

```bash
vercel env add DB_HOST production
vercel env add DB_USER production
vercel env add DB_PASSWORD production
vercel env add ADMIN_PORTAL_PASSWORD production
vercel env add SESSION_SECRET production
# optional:
vercel env add DB_PORT production
vercel env add DB_NAME production
```

---

## How auto-isolation works

Whenever a role is granted access to a target database (and whenever a database
is created), the portal automatically runs:

```sql
REVOKE CONNECT ON DATABASE "<db>" FROM PUBLIC;
```

for every non-template, non-system database. This removes the *default* PUBLIC
connect privilege so users can only reach databases they were **explicitly**
granted. Key points:

- Revoking PUBLIC does **not** remove explicit per-role `CONNECT` grants, so a
  user who was granted access keeps it.
- The operation is idempotent; PostgreSQL only emits a warning
  (“no privileges could be revoked”) when there’s nothing to revoke — the portal
  treats that as success.
- The following databases are **protected** and never touched:
  `postgres`, `template0`, `template1`, `azure_sys`, `azure_maintenance`.
- The confirmation dialog lists every isolation statement before it runs, and
  each one is written to the audit log.

Because this affects the whole cluster’s PUBLIC access, the UI states the side
effect explicitly before you confirm.

---

## Audit log

On first use the portal ensures `portal_admin.audit_log` exists in the `postgres`
maintenance database:

```sql
portal_admin.audit_log(
  id bigserial PRIMARY KEY,
  action text,
  target_role text,
  target_db text,
  sql_executed text,   -- secrets redacted
  status text,
  error text,          -- sanitized
  created_at timestamptz DEFAULT now()
)
```

Every mutating action writes one row per executed statement. Passwords are
redacted from `sql_executed`; connection strings/credentials are stripped from
`error`.

---

## Notes on the non-superuser admin

`nesr_scadmin` is **not** a Postgres superuser (an Azure Flexible Server
restriction). It has `CREATEDB` and `CREATEROLE` and is typically a member of
`azure_pg_admin`. Every feature is designed to work within those limits:

- **Ownership changes** require the admin to be able to `SET ROLE` to the new
  owner. For **Model A** the admin is made a member of the new group role; for
  **Model B** the admin is granted membership of the target user so it can
  perform the transfer. These membership grants are shown in the confirmation
  dialog.
- **Model B tradeoff:** after a direct transfer, a non-superuser admin may lose
  the ability to `DROP`/`ALTER` objects owned by the new owner unless it remains
  a member of that role. The UI warns about this; **Model A (co-ownership) is the
  recommended default.**

---

## Troubleshooting

- **“Could not load data from PostgreSQL.”** Check the `DB_*` settings and that
  the Azure firewall allows the connecting IP. TLS is required.
- **`SESSION_SECRET must be at least 32 characters`.** Generate a longer secret
  (see above).
- **Ownership transfer fails with a permissions error.** Confirm `nesr_scadmin`
  has `CREATEDB`/`CREATEROLE` and is a member of `azure_pg_admin`; some transfers
  require membership of the source/target roles, which the plan grants explicitly.
- **A revoke reports “tolerated” warnings.** That’s expected when the privilege
  didn’t exist — the action still succeeded.

---

Built for internal NESR use. Prioritizes clarity and auditability over flash.
