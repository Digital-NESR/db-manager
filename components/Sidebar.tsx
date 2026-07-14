"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/dashboard", label: "Dashboard", hint: "Who has access to what" },
  { href: "/access-matrix", label: "Access Matrix", hint: "Users × databases" },
  { href: "/create-role", label: "Create Role", hint: "Add a login user" },
  { href: "/manage-access", label: "Manage Access", hint: "Grant / revoke" },
  { href: "/databases", label: "Databases", hint: "Create a database" },
  { href: "/schema-export", label: "Schema Export", hint: "Columns & constraints" },
  { href: "/audit-log", label: "Audit Log", hint: "History of changes" },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <nav className="flex h-full flex-col gap-1 p-3">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-md px-3 py-2 text-sm transition-colors ${
              active
                ? "bg-brand text-brand-fg"
                : "text-ink/70 hover:bg-ink/5 hover:text-ink"
            }`}
          >
            <span className="block font-medium">{item.label}</span>
            <span
              className={`block text-[11px] ${
                active ? "text-brand-fg/70" : "text-ink/40"
              }`}
            >
              {item.hint}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
