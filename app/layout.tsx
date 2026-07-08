import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NESR Postgres Admin Portal",
  description: "Administer PostgreSQL roles, databases, access and ownership.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
