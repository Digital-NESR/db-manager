import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/constants";

/**
 * Fast, edge-safe gate: if the session cookie is absent on a protected page,
 * redirect to /login before rendering. This is a UX/defense-in-depth layer —
 * authoritative verification (signature + expiry) still happens server-side in
 * the (portal) layout and in every API route via requireApiSession().
 */
export function middleware(req: NextRequest) {
  const hasCookie = req.cookies.has(SESSION_COOKIE_NAME);
  if (!hasCookie) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Protect the app pages. Excludes /login, all /api routes (they return 401
  // themselves), Next internals, and static assets.
  matcher: [
    "/dashboard/:path*",
    "/access-matrix/:path*",
    "/create-role/:path*",
    "/manage-access/:path*",
    "/databases/:path*",
    "/schema-export/:path*",
    "/audit-log/:path*",
  ],
};
