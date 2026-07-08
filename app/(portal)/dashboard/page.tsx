import { PageHeader } from "@/components/ui";
import { ErrorBanner } from "@/components/ErrorBanner";
import { getDashboardData } from "@/lib/queries";
import { sanitizeError } from "@/lib/errors";
import { DashboardView } from "./DashboardView";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  let content;
  try {
    const data = await getDashboardData();
    content = (
      <DashboardView
        loginRoles={data.loginRoles}
        databases={data.databases}
        memberships={data.memberships}
      />
    );
  } catch (err) {
    content = <ErrorBanner message={sanitizeError(err)} />;
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Who has access to what — roles, databases, ownership and memberships."
      />
      {content}
    </>
  );
}
