import "server-only";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "./constants";

export { SESSION_COOKIE_NAME };

/**
 * Single-admin session. The session cookie is httpOnly, signed/encrypted by
 * iron-session, and never contains any Postgres or portal credentials.
 */

export interface SessionData {
  isLoggedIn: boolean;
  loginAt: number; // epoch ms
}

const TWELVE_HOURS_SECONDS = 12 * 60 * 60;
const TWELVE_HOURS_MS = TWELVE_HOURS_SECONDS * 1000;

function getSessionPassword(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "SESSION_SECRET must be set and at least 32 characters long. See .env.example."
    );
  }
  return secret;
}

export function getSessionOptions(): SessionOptions {
  return {
    password: getSessionPassword(),
    cookieName: SESSION_COOKIE_NAME,
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: TWELVE_HOURS_SECONDS,
    },
  };
}

export async function getSession() {
  const cookieStore = await cookies();
  return getIronSession<SessionData>(cookieStore, getSessionOptions());
}

/** True if a valid, non-expired session exists. */
export async function isAuthenticated(): Promise<boolean> {
  const session = await getSession();
  if (!session.isLoggedIn || !session.loginAt) return false;
  if (Date.now() - session.loginAt > TWELVE_HOURS_MS) {
    // Expired beyond the 12h window — treat as logged out.
    return false;
  }
  return true;
}

/**
 * For route handlers: returns a 401 NextResponse if the request is not
 * authenticated, or null if it is. Usage:
 *   const denied = await requireApiSession();
 *   if (denied) return denied;
 */
export async function requireApiSession(): Promise<NextResponse | null> {
  if (await isAuthenticated()) return null;
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/**
 * For server components / pages: redirects to /login if not authenticated.
 */
export async function requirePageSession(): Promise<void> {
  if (!(await isAuthenticated())) {
    redirect("/login");
  }
}

export async function createLoginSession(): Promise<void> {
  const session = await getSession();
  session.isLoggedIn = true;
  session.loginAt = Date.now();
  await session.save();
}

export async function destroySession(): Promise<void> {
  const session = await getSession();
  session.destroy();
}
