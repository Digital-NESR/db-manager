import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { listDatabases, listAllRoleNames } from "@/lib/queries";
import { getAdminRole } from "@/lib/db";
import { sanitizeError } from "@/lib/errors";
import { DatabasesClient } from "./DatabasesClient";

export const dynamic = "force-dynamic";

export default async function DatabasesPage() {
  let content;
  try {
    const [databases, roles] = await Promise.all([
      listDatabases(),
      listAllRoleNames(),
    ]);
    content = (
      <DatabasesClient
        databases={databases}
        roles={roles}
        adminRole={getAdminRole()}
      />
    );
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Databases"
        description="Create databases (auto-isolated on creation) and review existing ones."
      />
      {content}
    </>
  );
}
