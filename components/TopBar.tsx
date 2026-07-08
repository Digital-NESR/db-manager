"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TopBar({ adminRole, host }: { adminRole: string; host: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <header className="flex h-14 items-center justify-between border-b border-line bg-panel px-4">
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-brand text-[11px] font-bold text-brand-fg">
          NESR
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-ink">Postgres Admin Portal</div>
          <div className="text-[11px] text-ink/50">
            {adminRole} @ {host}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={logout}
        disabled={busy}
        className="rounded-md border border-line px-3 py-1.5 text-sm font-medium text-ink/70 hover:bg-ink/5 disabled:opacity-50"
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
    </header>
  );
}
