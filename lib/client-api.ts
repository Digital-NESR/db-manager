import type { ActionResponse } from "./types";

/** Client-side helpers for calling the portal API routes. No secrets here. */

function handleAuth(status: number) {
  if (status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
  }
}

export async function postJson(
  url: string,
  body: unknown
): Promise<ActionResponse> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  handleAuth(res.status);
  const data = (await res.json().catch(() => ({}))) as ActionResponse;
  if (!res.ok && data.error === undefined) {
    return { ok: false, error: `Request failed (${res.status}).` };
  }
  return data;
}

export async function getJson<T = Record<string, unknown>>(
  url: string
): Promise<{ ok: boolean; error?: string; data?: T }> {
  const res = await fetch(url);
  handleAuth(res.status);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: json?.error ?? `Request failed (${res.status}).` };
  }
  return { ok: true, data: json as T };
}

/** Cryptographically strong password generator (~20 chars, mixed classes). */
export function generatePassword(length = 20): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#%^*-_=+";
  const all = upper + lower + digits + symbols;

  const pick = (set: string, n: number) => {
    const out: string[] = [];
    const arr = new Uint32Array(n);
    crypto.getRandomValues(arr);
    for (let i = 0; i < n; i++) out.push(set[arr[i] % set.length]);
    return out;
  };

  // Guarantee at least one of each class, then fill the rest.
  let chars = [
    ...pick(upper, 1),
    ...pick(lower, 1),
    ...pick(digits, 1),
    ...pick(symbols, 1),
    ...pick(all, Math.max(0, length - 4)),
  ];

  // Fisher–Yates shuffle using crypto randomness.
  const rand = new Uint32Array(chars.length);
  crypto.getRandomValues(rand);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
