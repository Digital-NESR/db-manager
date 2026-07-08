import { NextRequest } from "next/server";
import { requireApiSession } from "@/lib/session";
import { ok, serverError } from "@/lib/http";
import { readAuditLog, listAuditActions } from "@/lib/audit";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const sp = req.nextUrl.searchParams;
  const action = sp.get("action") || undefined;
  const from = sp.get("from") || undefined;
  const to = sp.get("to") || undefined;
  const limit = sp.get("limit") ? Number(sp.get("limit")) : undefined;

  try {
    const [rows, actions] = await Promise.all([
      readAuditLog({ action, from, to, limit }),
      listAuditActions(),
    ]);
    return ok({ rows, actions });
  } catch (err) {
    return serverError(err);
  }
}
