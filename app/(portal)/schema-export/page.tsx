import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { listDatabases } from "@/lib/queries";
import { sanitizeError } from "@/lib/errors";
import { SchemaExportClient } from "./SchemaExportClient";

export const dynamic = "force-dynamic";

export default async function SchemaExportPage() {
  let content;
  try {
    const dbs = await listDatabases();
    content = <SchemaExportClient databases={dbs.map((d) => d.name)} />;
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Schema Export"
        description="Inspect and export a database's columns and constraints (.xlsx / .csv)."
      />
      {content}
    </>
  );
}
