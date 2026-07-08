import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { listAllRoleNames, listDatabases } from "@/lib/queries";
import { getAdminRole } from "@/lib/db";
import { sanitizeError } from "@/lib/errors";
import { ManageAccessForm } from "./ManageAccessForm";

export const dynamic = "force-dynamic";

export default async function ManageAccessPage() {
  let content;
  try {
    const [roles, dbs] = await Promise.all([listAllRoleNames(), listDatabases()]);
    content = (
      <ManageAccessForm
        roles={roles}
        databases={dbs.map((d) => d.name)}
        adminRole={getAdminRole()}
      />
    );
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Manage Access"
        description="Grant or revoke database access with presets, or transfer ownership."
      />
      {content}
    </>
  );
}
