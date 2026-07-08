"use client";

import Link from "next/link";
import { DataTable, type Column } from "@/components/DataTable";
import { Card, Badge, BoolBadge } from "@/components/ui";
import type { LoginRole, DatabaseInfo, Membership } from "@/lib/queries";

export function DashboardView({
  loginRoles,
  databases,
  memberships,
}: {
  loginRoles: LoginRole[];
  databases: DatabaseInfo[];
  memberships: Membership[];
}) {
  const roleColumns: Column<LoginRole>[] = [
    { key: "rolname", label: "Role" },
    { key: "rolcanlogin", label: "Login", render: (r) => <BoolBadge value={r.rolcanlogin} /> },
    { key: "rolcreatedb", label: "CreateDB", render: (r) => <BoolBadge value={r.rolcreatedb} /> },
    {
      key: "rolcreaterole",
      label: "CreateRole",
      render: (r) => <BoolBadge value={r.rolcreaterole} />,
    },
    { key: "rolsuper", label: "Super", render: (r) => <BoolBadge value={r.rolsuper} /> },
    { key: "rolinherit", label: "Inherit", render: (r) => <BoolBadge value={r.rolinherit} /> },
  ];

  const dbColumns: Column<DatabaseInfo>[] = [
    {
      key: "name",
      label: "Database",
      render: (d) => (
        <Link
          href={`/dashboard/${encodeURIComponent(d.name)}`}
          className="font-medium text-brand hover:underline"
        >
          {d.name}
        </Link>
      ),
    },
    { key: "owner", label: "Owner" },
    {
      key: "public_connect",
      label: "PUBLIC connect",
      value: (d) => d.public_connect,
      render: (d) =>
        d.public_connect ? (
          <Badge tone="warn">open to PUBLIC</Badge>
        ) : (
          <Badge tone="good">isolated</Badge>
        ),
    },
  ];

  const memberColumns: Column<Membership>[] = [
    { key: "group_role", label: "Group role" },
    { key: "member", label: "Member" },
    {
      key: "admin_option",
      label: "Admin option",
      render: (m) => <BoolBadge value={m.admin_option} />,
    },
  ];

  return (
    <div className="space-y-6">
      <Card
        title="Login roles"
        description="Roles that can log in (pg_roles where rolcanlogin = true)."
      >
        <DataTable columns={roleColumns} rows={loginRoles} initialSortKey="rolname" />
      </Card>

      <Card
        title="Databases"
        description="Non-template databases and their owners. Click a database to drill down."
      >
        <DataTable columns={dbColumns} rows={databases} initialSortKey="name" />
      </Card>

      <Card
        title="Group / role memberships"
        description="From pg_auth_members — which roles belong to which group roles."
      >
        <DataTable
          columns={memberColumns}
          rows={memberships}
          initialSortKey="group_role"
          emptyText="No group memberships."
        />
      </Card>
    </div>
  );
}
