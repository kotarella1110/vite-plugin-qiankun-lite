import { defineConfig, devices } from "@playwright/test";

const scriptSuffix = process.env.E2E_VITE === "vite-plus" ? ":vite-plus" : "";
// A dev server left running on the same port would otherwise be tested
// instead of the build.
const reuseExistingServer =
  !process.env.CI && process.env.E2E_MODE !== "preview";
const serveApp = (app: string) =>
  process.env.E2E_MODE === "preview"
    ? `vp run --filter ${app} build${scriptSuffix} && vp run --filter ${app} preview${scriptSuffix}`
    : `vp run --filter ${app} dev${scriptSuffix}`;

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./e2e",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: "html",
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: "http://localhost:8000",

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },

    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: serveApp("main-app"),
      url: "http://localhost:8000",
      timeout: 180_000,
      reuseExistingServer,
    },
    {
      command: serveApp("react-app"),
      url: "http://localhost:8001",
      timeout: 180_000,
      reuseExistingServer,
    },
    {
      command: serveApp("vue-app"),
      url: "http://localhost:8002",
      timeout: 180_000,
      reuseExistingServer,
    },
    {
      command: serveApp("svelte-app"),
      url: "http://localhost:8003",
      timeout: 180_000,
      reuseExistingServer,
    },
  ],
});
