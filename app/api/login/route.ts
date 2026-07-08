import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { createLoginSession } from "@/lib/session";
import {
  loginLockoutSeconds,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

function safeEqual(a: string, b: string): boolean {
  // Hash both sides so timingSafeEqual gets equal-length buffers regardless of
  // the input lengths (avoids leaking the expected length via timing/exception).
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export async function POST(req: NextRequest) {
  const lockout = loginLockoutSeconds();
  if (lockout > 0) {
    return NextResponse.json(
      { error: `Too many failed attempts. Try again in ${lockout}s.` },
      { status: 429 }
    );
  }

  const expected = process.env.ADMIN_PORTAL_PASSWORD;
  if (!expected) {
    return NextResponse.json(
      { error: "Server is not configured (ADMIN_PORTAL_PASSWORD missing)." },
      { status: 500 }
    );
  }

  let password = "";
  try {
    const body = await req.json();
    password = typeof body?.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!password || !safeEqual(password, expected)) {
    recordLoginFailure();
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }

  recordLoginSuccess();
  await createLoginSession();
  return NextResponse.json({ ok: true });
}
