import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { ok, badRequest, serverError } from "@/lib/http";
import { listTableOwners } from "@/lib/queries";
import { databaseExists } from "@/lib/access";
import { InvalidIdentifierError } from "@/lib/sql-safety";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const db = (req.nextUrl.searchParams.get("db") ?? "").trim();
  if (!db) return badRequest("Query parameter 'db' is required.");

  try {
    if (!(await databaseExists(db))) return badRequest(`Database "${db}" does not exist.`);
    const tables = await listTableOwners(db);
    return ok({ tables });
  } catch (err) {
    if (err instanceof InvalidIdentifierError) return badRequest(err.message);
    return serverError(err);
  }
}
