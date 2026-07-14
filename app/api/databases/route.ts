import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { readJson, ok, badRequest, serverError } from "@/lib/http";
import { executeStatements, toPreview, type PlannedStatement } from "@/lib/statements";
import { buildCreateDatabaseStatements } from "@/lib/provisioning";
import {
  databaseExists,
  roleExists,
  buildDatabaseOwnerStatements,
  buildTeamResyncStatements,
} from "@/lib/access";
import { listDatabases, listAllRoleNames } from "@/lib/queries";
import { getAdminRole } from "@/lib/db";
import { InvalidIdentifierError } from "@/lib/sql-safety";
import { UserError } from "@/lib/errors";

export const runtime = "nodejs";

type Op = "create" | "set-owner" | "resync-team";

interface Body {
  op?: Op;
  name?: string;
  owner?: string;
  mode?: "plan" | "execute";
}

export async function GET() {
  const denied = await requireApiSession();
  if (denied) return denied;
  try {
    const [databases, roles] = await Promise.all([
      listDatabases(),
      listAllRoleNames(),
    ]);
    return ok({ databases, roles, adminRole: getAdminRole() });
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const body = await readJson<Body>(req);
  const op: Op = body.op ?? "create";
  const name = (body.name ?? "").trim();
  const mode = body.mode ?? "plan";

  if (!name) return badRequest("Database name is required.");

  try {
    /* ---------------------------- create ---------------------------- */
    if (op === "create") {
      const owner = (body.owner ?? "").trim() || getAdminRole();
      if (await databaseExists(name)) {
        return badRequest(`Database "${name}" already exists.`);
      }
      if (!(await roleExists(owner))) {
        return badRequest(`Owner role "${owner}" does not exist.`);
      }
      const statements = await buildCreateDatabaseStatements(name, owner);
      if (mode === "plan") {
        return ok({
          plan: {
            statements: toPreview(statements),
            destructiveCount: statements.filter((s) => s.destructive).length,
            warnings: [
              `The new database will have PUBLIC CONNECT revoked (auto-isolation), and isolation ` +
                `will be reasserted across other databases.`,
            ],
            action: "create_database",
          },
        });
      }
      const outcome = await executeStatements(statements, {
        action: "create_database",
        targetRole: owner,
        targetDb: name,
      });
      return ok({
        success: outcome.ok,
        summary: outcome.ok
          ? `Database "${name}" created (owner ${owner}).`
          : `Database creation completed with errors for "${name}".`,
        results: outcome.results,
      });
    }

    // Both remaining ops require an existing database.
    if (!(await databaseExists(name))) {
      return badRequest(`Database "${name}" does not exist.`);
    }

    /* -------------------------- set-owner --------------------------- */
    if (op === "set-owner") {
      const owner = (body.owner ?? "").trim();
      if (!owner) return badRequest("A new owner is required.");
      if (!(await roleExists(owner))) {
        return badRequest(`Owner role "${owner}" does not exist.`);
      }
      const statements = await buildDatabaseOwnerStatements(name, owner);
      if (statements.length === 0) {
        return ok({
          success: true,
          summary: `"${name}" is already owned by ${owner} — nothing to do.`,
          results: [],
        });
      }
      if (mode === "plan") {
        return ok({
          plan: {
            statements: toPreview(statements),
            destructiveCount: statements.filter((s) => s.destructive).length,
            warnings: [
              `Changes ONLY the database owner (not schema/table ownership). Table access is ` +
                `managed separately via Manage Access.`,
            ],
            action: "change_db_owner",
          },
        });
      }
      const outcome = await executeStatements(statements, {
        action: "change_db_owner",
        targetRole: owner,
        targetDb: name,
      });
      return ok({
        success: outcome.ok,
        summary: outcome.ok
          ? `Owner of "${name}" changed to ${owner}.`
          : `Owner change completed with errors for "${name}".`,
        results: outcome.results,
      });
    }

    /* ------------------------- resync-team -------------------------- */
    if (op === "resync-team") {
      const plan = await buildTeamResyncStatements(name);
      if (mode === "plan") {
        return ok({
          plan: {
            statements: toPreview(plan.statements),
            destructiveCount: plan.statements.filter((s) => s.destructive).length,
            warnings: plan.warnings,
            action: "resync_team",
          },
        });
      }
      const outcome = await executeStatements(plan.statements, {
        action: "resync_team",
        targetDb: name,
      });
      return ok({
        success: outcome.ok,
        summary: outcome.ok
          ? `Re-synced object ownership to the team for "${name}".`
          : `Re-sync completed with errors for "${name}".`,
        results: outcome.results,
      });
    }

    return badRequest(`Unknown op "${op}".`);
  } catch (err) {
    if (err instanceof InvalidIdentifierError || err instanceof UserError) {
      return badRequest(err.message);
    }
    return serverError(err);
  }
}
