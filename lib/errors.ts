import { redactSql } from "./sql-safety";

/**
 * Turn an unknown thrown value into a safe, human-readable message that will
 * never leak the connection string, credentials, or password literals to the
 * client or the audit log.
 */
export function sanitizeError(err: unknown): string {
  let message = "";
  if (err instanceof Error) {
    message = err.message;
  } else if (typeof err === "string") {
    message = err;
  } else {
    message = "Unknown error";
  }

  // Strip anything that looks like a postgres connection URI.
  message = message.replace(
    /postgres(?:ql)?:\/\/[^\s'"]+/gi,
    "postgres://***REDACTED***"
  );

  // Strip password literals if any leaked into a driver error.
  message = redactSql(message);

  // Strip host:port that includes credentials just in case.
  message = message.replace(/:\/\/[^@\s]+@/g, "://***@");

  return message.trim() || "Unknown error";
}
