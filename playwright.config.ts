import { defineConfig } from "@playwright/test";

const SERVER_URL = process.env.TOURANKI_SERVER_URL ?? "http://127.0.0.1:8080";
const WEB_URL = process.env.DEMO_URL ?? "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "test/e2e",
  timeout: 120000,
  workers: 1,
  use: {
    baseURL: WEB_URL,
    viewport: { width: 1440, height: 1100 },
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // 端到端跑真链路：Go 服务端（默认 8080，已被占用则复用）+ Vite 前端（默认 5173）。
  webServer: [
    {
      command: "go run ./cmd/touranki-server",
      cwd: "../touranki-server",
      url: `${SERVER_URL}/healthz`,
      reuseExistingServer: true,
      timeout: 120000,
      env: { TOURANKI_ADDR: "127.0.0.1:8080", TOURANKI_TURN_TIMEOUT: "300s" },
    },
    {
      command: "pnpm dev",
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 120000,
      env: { TOURANKI_SERVER_URL: SERVER_URL },
    },
  ],
});
