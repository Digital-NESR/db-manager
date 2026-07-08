import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await isAuthenticated()) redirect("/dashboard");

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-brand text-sm font-bold text-brand-fg">
            NESR
          </div>
          <h1 className="text-lg font-semibold text-ink">Postgres Admin Portal</h1>
          <p className="mt-1 text-sm text-ink/60">
            Enter the admin password to continue.
          </p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
