import type { NextConfig } from "next";
const config: NextConfig = {
  skipTrailingSlashRedirect: true,
  devIndicators: false,
  serverExternalPackages: ["pg", "@faker-js/faker"],
  experimental: { optimizePackageImports: ["@phosphor-icons/react"] },
};
export default config;
