import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { readJson, ok, badRequest, serverError } from "@/lib/http";
import { executeStatements } from "@/lib/statements";
import {
  buildCreateRoleStatements,
  buildConnectionStrings,
  assertRoleAvailable,
} from "@/lib/provisioning";
import { InvalidIdentifierError, InvalidPasswordError } from "@/lib/sql-safety";

export const runtime = "nodejs";

interface Body {
  role?: string;
  password?: string;
  database?: string;
}

export async function POST(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const body = await readJson<Body>(req);
  const role = (body.role ?? "").trim();
  const password = body.password ?? "";
  const database = (body.database ?? "").trim() || undefined;

  try {
    await assertRoleAvailable(role);
    const statements = buildCreateRoleStatements(role, password);
    const outcome = await executeStatements(statements, {
      action: "create_role",
      targetRole: role,
      targetDb: database ?? null,
    });

    if (!outcome.ok) {
      return ok({
        success: false,
        summary: `Failed to create role "${role}".`,
        results: outcome.results,
      });
    }

    // The connection strings are returned once, never persisted or audited.
    const connectionStrings = buildConnectionStrings(role, password, database);
    return ok({
      success: true,
      summary: `Role "${role}" created.`,
      results: outcome.results,
      connectionStrings,
    });
  } catch (err) {
    if (err instanceof InvalidIdentifierError || err instanceof InvalidPasswordError) {
      return badRequest(err.message);
    }
    if (err instanceof Error && err.message.includes("already exists")) {
      return badRequest(err.message);
    }
    return serverError(err);
  }
}
