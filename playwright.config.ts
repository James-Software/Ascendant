import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.ASCENDANT_E2E_PORT ?? 3137);
const url = `http://127.0.0.1:${port}`;
const database = process.env.ASCENDANT_E2E_DATABASE_URL;
const parsed = database ? URL.parse(database) : null;
if (database && (!parsed || !["postgres:", "postgresql:"].includes(parsed.protocol) ||
  !["127.0.0.1", "[::1]"].includes(parsed.hostname) || !/^\/ascendant_e2e_[a-z0-9_]+$/.test(parsed.pathname) ||
  parsed.search || parsed.hash)) {
  throw new Error("Browser DB tests require a disposable loopback ascendant_e2e_* database");
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.playwright.ts",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: url,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 5"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ASCENDANT_DEV_AUTH: "1",
      ASCENDANT_LOCAL_DB: "1",
      ASCENDANT_SESSION_SECRET: randomBytes(32).toString("hex"),
      DATABASE_URL: database ?? "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      OPENAI_API_KEY: "",
    },
  },
});
