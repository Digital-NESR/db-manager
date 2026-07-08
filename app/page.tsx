import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await isAuthenticated()) redirect("/dashboard");
  redirect("/login");
}
