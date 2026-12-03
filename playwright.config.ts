import { defineConfig, devices } from "@playwright/test";

const chromiumPort = 4312;
const webKitPort = 4314;
const testURL = (port: number) => `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 60000,
  workers: 1,
  use: { trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: testURL(chromiumPort),
        ...(process.env.PLAYWRIGHT_MOBILE
          ? {
              viewport: { width: 390, height: 844 },
              isMobile: true,
              hasTouch: true,
            }
          : {}),
        ...(process.env.PLAYWRIGHT_CHANNEL
          ? { channel: process.env.PLAYWRIGHT_CHANNEL }
          : {}),
      },
    },
    {
      name: "iphone-webkit",
      use: { ...devices["iPhone 13"], baseURL: testURL(webKitPort) },
    },
  ],
  // Give each browser project its own database and sign-in rate limit.
  webServer: [chromiumPort, webKitPort].map((port) => ({
    command: "node tests/browser-server.mjs",
    url: testURL(port) + "/api/health",
    env: { TASKORBIT_E2E_PORT: String(port) },
    reuseExistingServer: false,
    timeout: 30000,
  })),
});
