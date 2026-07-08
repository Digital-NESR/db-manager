import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { readAuditLog, listAuditActions } from "@/lib/audit";
import { sanitizeError } from "@/lib/errors";
import { AuditLogClient } from "./AuditLogClient";

export const dynamic = "force-dynamic";

export default async function AuditLogPage() {
  let content;
  try {
    const [rows, actions] = await Promise.all([
      readAuditLog({ limit: 500 }),
      listAuditActions(),
    ]);
    content = <AuditLogClient initialRows={rows} initialActions={actions} />;
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Audit Log"
        description="Persistent history of every mutating action (portal_admin.audit_log)."
      />
      {content}
    </>
  );
}
