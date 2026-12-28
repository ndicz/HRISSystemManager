import { defineConfig } from "@playwright/test";

// npm test          → runs in the background
// npm run test:lihat → the same, slowly, in a browser window you can follow
//                      (JEDA = pause per action in ms, 1500 unless set)
// npm run test:laporan → opens the report of the last run
const watch = process.env.LIHAT === "1";

export default defineConfig({
  testDir: "./e2e",
  workers: 1, // the steps share one database
  timeout: watch ? 1_800_000 : 240_000,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    channel: "msedge", // already on Windows, so no browser download
    headless: !watch,
    launchOptions: { slowMo: watch ? Number(process.env.JEDA ?? 1500) : 0 },
    viewport: { width: 1366, height: 800 },
    actionTimeout: 60_000,
    screenshot: "only-on-failure",
  },
  // uses the running `npm run dev`, or starts one
  webServer: { command: "npm run dev", url: "http://localhost:3000/HRIS_APPS/login", reuseExistingServer: true, timeout: 120_000 },
});
