import "server-only";

/**
 * Best-effort in-memory brute-force throttle for the single login endpoint.
 * Serverless instances are ephemeral so this is not a hard guarantee, but it
 * meaningfully slows credential-stuffing against a warm instance.
 */

const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

declare global {
  // eslint-disable-next-line no-var
  var __nesrLoginState: { failures: number; firstFailureAt: number } | undefined;
}

function state() {
  if (!global.__nesrLoginState) {
    global.__nesrLoginState = { failures: 0, firstFailureAt: 0 };
  }
  return global.__nesrLoginState;
}

/** Returns seconds remaining in lockout, or 0 if not locked. */
export function loginLockoutSeconds(): number {
  const s = state();
  if (s.failures < MAX_FAILURES) return 0;
  const elapsed = Date.now() - s.firstFailureAt;
  if (elapsed >= WINDOW_MS) {
    // window expired -> reset
    s.failures = 0;
    s.firstFailureAt = 0;
    return 0;
  }
  return Math.ceil((WINDOW_MS - elapsed) / 1000);
}

export function recordLoginFailure(): void {
  const s = state();
  if (s.failures === 0 || Date.now() - s.firstFailureAt >= WINDOW_MS) {
    s.firstFailureAt = Date.now();
    s.failures = 1;
  } else {
    s.failures += 1;
  }
}

export function recordLoginSuccess(): void {
  const s = state();
  s.failures = 0;
  s.firstFailureAt = 0;
}
