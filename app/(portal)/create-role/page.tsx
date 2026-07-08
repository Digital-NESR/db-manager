import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { listDatabases } from "@/lib/queries";
import { sanitizeError } from "@/lib/errors";
import { CreateRoleForm } from "./CreateRoleForm";

export const dynamic = "force-dynamic";

export default async function CreateRolePage() {
  let content;
  try {
    const dbs = await listDatabases();
    content = <CreateRoleForm databases={dbs.map((d) => d.name)} />;
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Create Role"
        description="Add a new PostgreSQL login user and get its connection string."
      />
      {content}
    </>
  );
}
