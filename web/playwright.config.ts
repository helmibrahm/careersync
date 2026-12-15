import { defineConfig } from "@playwright/test";

const privateMode = process.env.CAREERSYNC_PRIVATE_E2E === "1";
const port = privateMode ? 4182 : 4178;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: privateMode
      ? `npx --no-install vite --host 127.0.0.1 --port ${port} --strictPort`
      : "npm run dev",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
