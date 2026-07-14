import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { getAccessMatrix } from "@/lib/queries";
import { sanitizeError } from "@/lib/errors";
import { AccessMatrixView } from "./AccessMatrixView";

export const dynamic = "force-dynamic";

export default async function AccessMatrixPage() {
  let content;
  try {
    const matrix = await getAccessMatrix();
    content = <AccessMatrixView databases={matrix.databases} rows={matrix.rows} />;
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Access Matrix"
        description="At a glance: which login users can reach which databases, and how."
      />
      {content}
    </>
  );
}
