import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { readJson, ok, badRequest, serverError } from "@/lib/http";
import { executeStatements, toPreview } from "@/lib/statements";
import { buildCreateDatabaseStatements } from "@/lib/provisioning";
import { databaseExists, roleExists } from "@/lib/access";
import { listDatabases, listAllRoleNames } from "@/lib/queries";
import { getAdminRole } from "@/lib/db";
import { InvalidIdentifierError } from "@/lib/sql-safety";

export const runtime = "nodejs";

interface Body {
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
  const name = (body.name ?? "").trim();
  const owner = (body.owner ?? "").trim() || getAdminRole();
  const mode = body.mode ?? "plan";

  if (!name) return badRequest("Database name is required.");

  try {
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
  } catch (err) {
    if (err instanceof InvalidIdentifierError) return badRequest(err.message);
    return serverError(err);
  }
}
