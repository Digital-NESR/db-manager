import { NextResponse } from "next/server";
import { sanitizeError } from "./errors";

export function ok(data: Record<string, unknown>) {
  return NextResponse.json({ ok: true, ...data });
}

export function badRequest(message: string) {
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}

export function serverError(err: unknown) {
  return NextResponse.json(
    { ok: false, error: sanitizeError(err) },
    { status: 500 }
  );
}

/** Parse a JSON request body, returning {} on empty/invalid input. */
export async function readJson<T = Record<string, unknown>>(
  req: Request
): Promise<T> {
  try {
    const text = await req.text();
    if (!text) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}
