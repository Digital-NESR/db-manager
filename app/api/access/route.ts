import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { readJson, ok, badRequest, serverError } from "@/lib/http";
import { executeStatements, toPreview, type PlannedStatement } from "@/lib/statements";
import {
  buildGrantStatements,
  buildRevokeStatements,
  buildTeamGrantStatements,
  buildTeamRevokeStatements,
  roleExists,
  databaseExists,
  type AccessPreset,
  type OwnerModel,
} from "@/lib/access";
import { InvalidIdentifierError } from "@/lib/sql-safety";
import { UserError } from "@/lib/errors";

export const runtime = "nodejs";

interface Body {
  role?: string;
  database?: string;
  action?: "grant" | "revoke";
  preset?: AccessPreset;
  ownerModel?: OwnerModel;
  mode?: "plan" | "execute";
}

const PRESETS: AccessPreset[] = [
  "read-only",
  "read-write",
  "full-owner",
  "developer-team",
];

function auditAction(body: Body): string {
  if (body.action === "revoke") return "revoke_access";
  if (body.preset === "full-owner") return `grant_full_owner_${body.ownerModel ?? "A"}`;
  if (body.preset === "developer-team") return "grant_developer_team";
  return `grant_${body.preset}`;
}

function baseWarnings(statements: PlannedStatement[], body: Body): string[] {
  const warnings: string[] = [];
  const isolationDbs = statements
    .filter((s) => s.note?.startsWith("Auto-isolation"))
    .map((s) => s.sql.match(/DATABASE "([^"]+)"/)?.[1])
    .filter(Boolean) as string[];
  if (isolationDbs.length > 0) {
    warnings.push(
      `Auto-isolation will REVOKE CONNECT ... FROM PUBLIC on ${isolationDbs.length} database(s): ` +
        `${isolationDbs.join(", ")}. Explicit per-role grants are preserved, but any role that ` +
        `relied on the default PUBLIC connect will lose access to those databases.`
    );
  }
  if (body.action === "grant" && body.preset === "full-owner") {
    if ((body.ownerModel ?? "A") === "A") {
      warnings.push(
        `Model A (group co-ownership): a group role "${body.database}_owners" will own the database ` +
          `and both the admin and ${body.role} will be members. Both keep full control.`
      );
    } else {
      warnings.push(
        `Model B (direct transfer): ${body.role} becomes the sole owner. The admin is a non-superuser, ` +
          `so after transfer it may lose the ability to DROP/ALTER objects owned by ${body.role} unless ` +
          `it stays a member of that role.`
      );
    }
  }
  if (body.action === "revoke") {
    warnings.push(
      `This removes ${body.role}'s access on ${body.database} (privileges, CONNECT, and team membership). This is destructive.`
    );
  }
  return warnings;
}

export async function POST(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const body = await readJson<Body>(req);
  const role = (body.role ?? "").trim();
  const database = (body.database ?? "").trim();
  const action = body.action;
  const mode = body.mode ?? "plan";

  if (action !== "grant" && action !== "revoke") {
    return badRequest("action must be 'grant' or 'revoke'.");
  }
  if (!role || !database) {
    return badRequest("Both role and database are required.");
  }
  if (action === "grant" && (!body.preset || !PRESETS.includes(body.preset))) {
    return badRequest("A valid preset is required for grant.");
  }

  try {
    if (!(await roleExists(role))) return badRequest(`Role "${role}" does not exist.`);
    if (!(await databaseExists(database)))
      return badRequest(`Database "${database}" does not exist.`);

    let statements: PlannedStatement[];
    let extraWarnings: string[] = [];

    if (action === "grant") {
      if (body.preset === "developer-team") {
        const plan = await buildTeamGrantStatements(role, database);
        statements = plan.statements;
        extraWarnings = plan.warnings;
      } else {
        statements = await buildGrantStatements({
          role,
          database,
          preset: body.preset as AccessPreset,
          ownerModel: body.ownerModel,
        });
      }
    } else {
      // Revoke everything: privilege grants AND team-group membership.
      const [team, priv] = await Promise.all([
        buildTeamRevokeStatements(role, database),
        buildRevokeStatements(role, database),
      ]);
      statements = [...team, ...priv];
    }

    const destructiveCount = statements.filter((s) => s.destructive).length;

    if (mode === "plan") {
      return ok({
        plan: {
          statements: toPreview(statements),
          destructiveCount,
          warnings: [...baseWarnings(statements, body), ...extraWarnings],
          action,
        },
      });
    }

    const outcome = await executeStatements(statements, {
      action: auditAction(body),
      targetRole: role,
      targetDb: database,
    });
    return ok({
      success: outcome.ok,
      summary: outcome.ok
        ? `${action === "grant" ? "Granted" : "Revoked"} access for "${role}" on "${database}".`
        : `Operation completed with errors for "${role}" on "${database}".`,
      results: outcome.results,
    });
  } catch (err) {
    if (err instanceof InvalidIdentifierError || err instanceof UserError) {
      return badRequest(err.message);
    }
    return serverError(err);
  }
}
