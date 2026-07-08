import { requirePageSession } from "@/lib/session";
import { getAdminRole, getServerInfo } from "@/lib/db";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageSession();

  // Non-secret metadata only (never the password).
  let adminRole = "admin";
  let host = "";
  try {
    adminRole = getAdminRole();
    host = getServerInfo().host;
  } catch {
    /* env not configured yet — layout still renders */
  }

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar adminRole={adminRole} host={host} />
      <div className="flex flex-1">
        <aside className="w-60 shrink-0 border-r border-line bg-panel">
          <Sidebar />
        </aside>
        <main className="flex-1 overflow-x-hidden px-6 py-6">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
