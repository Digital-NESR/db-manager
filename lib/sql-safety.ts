/**
 * SQL safety helpers.
 *
 * Identifiers (role/database/schema names) CANNOT be passed as bound query
 * parameters in PostgreSQL, so they must be validated against a strict allowlist
 * and quoted. Passwords used in CREATE ROLE / ALTER ROLE run in a DDL context
 * that also cannot be parameterized, so they are escaped as SQL string literals.
 *
 * Nothing in this module ever string-concatenates unvalidated input into SQL.
 */

/** PostgreSQL identifier limit is 63 bytes (NAMEDATALEN - 1). */
const MAX_IDENTIFIER_LENGTH = 63;

/** Strict allowlist: must start with a letter/underscore, then letters/digits/underscores. */
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class InvalidIdentifierError extends Error {
  constructor(kind: string, value: string) {
    super(
      `Invalid ${kind} "${value}". Names must match ^[A-Za-z_][A-Za-z0-9_]*$ ` +
        `and be at most ${MAX_IDENTIFIER_LENGTH} characters.`
    );
    this.name = "InvalidIdentifierError";
  }
}

export class InvalidPasswordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPasswordError";
  }
}

/**
 * Validate that a string is a legal, safe SQL identifier. Throws otherwise.
 * Returns the (unquoted) validated identifier.
 */
export function assertIdentifier(value: string, kind = "identifier"): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDENTIFIER_LENGTH ||
    !IDENTIFIER_RE.test(value)
  ) {
    throw new InvalidIdentifierError(kind, String(value));
  }
  return value;
}

/**
 * Validate and double-quote an identifier for safe interpolation into SQL.
 * e.g. quoteIdent("my_role") => `"my_role"`
 */
export function quoteIdent(value: string, kind = "identifier"): string {
  const validated = assertIdentifier(value, kind);
  // Defense in depth: even though the allowlist forbids double quotes, still
  // apply the standard doubling rule so this is safe if the allowlist ever changes.
  return `"${validated.replace(/"/g, '""')}"`;
}

/**
 * Validate a password intended for use as a SQL string literal in a DDL
 * statement (CREATE ROLE ... PASSWORD '...'). We require printable ASCII with a
 * sane length and reject NUL / control characters. The value is still escaped by
 * quoteLiteral() before use; this validation is an additional guard.
 */
export function assertPassword(value: string): string {
  if (typeof value !== "string") {
    throw new InvalidPasswordError("Password must be a string.");
  }
  if (value.length < 8 || value.length > 128) {
    throw new InvalidPasswordError("Password must be between 8 and 128 characters.");
  }
  // Printable ASCII only (0x20–0x7E). Rejects NUL, newlines, and control chars
  // that could break out of / confuse the string literal.
  if (!/^[\x20-\x7E]+$/.test(value)) {
    throw new InvalidPasswordError(
      "Password must contain only printable ASCII characters (no control characters)."
    );
  }
  return value;
}

/**
 * Escape a string as a single-quoted SQL literal.
 *
 * PostgreSQL uses standard_conforming_strings=on by default (backslashes are
 * literal), so only single quotes need doubling. We guard the value with
 * assertPassword() upstream for the password case.
 */
export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Redact secrets before a SQL string is stored in the audit log or shown to the
 * client. Replaces any PASSWORD '...' literal with PASSWORD '***REDACTED***'.
 */
export function redactSql(sql: string): string {
  return sql.replace(/(PASSWORD\s+)'(?:[^']|'')*'/gi, "$1'***REDACTED***'");
}
