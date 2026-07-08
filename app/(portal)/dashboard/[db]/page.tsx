import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { getDrilldownData } from "@/lib/queries";
import { sanitizeError } from "@/lib/errors";
import { DrilldownView } from "./DrilldownView";

export const dynamic = "force-dynamic";

export default async function DrilldownPage({
  params,
}: {
  params: Promise<{ db: string }>;
}) {
  const { db } = await params;
  const database = decodeURIComponent(db);

  let content;
  try {
    const data = await getDrilldownData(database);
    content = (
      <DrilldownView
        tables={data.tables}
        grants={data.grants}
        schemaPrivileges={data.schemaPrivileges}
        connectPrivileges={data.connectPrivileges}
      />
    );
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <div className="mb-2">
        <Link href="/dashboard" className="text-xs text-brand hover:underline">
          ← Back to dashboard
        </Link>
      </div>
      <PageHeader
        title={`Database: ${database}`}
        description="Tables, ownership, and the privilege matrix for this database."
      />
      {content}
    </>
  );
}
