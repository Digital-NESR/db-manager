/** Presentational error banner (safe in server components). */
export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-red-500/50 bg-red-500/5 p-4">
      <p className="text-sm font-semibold text-red-700 dark:text-red-300">
        Could not load data from PostgreSQL
      </p>
      <p className="mt-1 text-sm text-ink/70">{message}</p>
      <p className="mt-2 text-xs text-ink/50">
        Check that the DB connection settings (DB_HOST, DB_PORT, DB_USER,
        DB_PASSWORD, DB_NAME) are correct and the server is reachable.
      </p>
    </div>
  );
}
