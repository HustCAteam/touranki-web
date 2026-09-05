import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "test/e2e",
  timeout: 120000,
  workers: 1,
  use: {
    baseURL: process.env.DEMO_URL ?? "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 1100 },
    launchOptions: process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : {},
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
