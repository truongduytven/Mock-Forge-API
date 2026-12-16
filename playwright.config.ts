import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "workspace.spec.ts",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.MOCK_TEST_ORIGIN,
    viewport: { width: 1280, height: 880 },
    permissions: ["clipboard-read", "clipboard-write"],
    screenshot: "only-on-failure",
    actionTimeout: 6000,
  },
});
