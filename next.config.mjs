/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep native/server-only libraries out of the client & server bundles so
  // they load from node_modules at runtime (required for `pg` and `exceljs`).
  serverExternalPackages: ["pg", "exceljs"],
  reactStrictMode: true,
};

export default nextConfig;
