// @ts-check

/** @type {import('@playwright/test').PlaywrightTestConfig} */
const config = {
  testDir: '.',
  testMatch: '**/*.e2e.js',
  timeout: 30_000,
  // CI retries once so a slow runner doesn't fail a good build; locally, fail fast.
  retries: process.env.CI ? 1 : 0,
  workers: 1,

  use: {
    baseURL: `http://127.0.0.1:${process.env.E2E_PORT || 3210}`,
    headless: true,
    channel: process.env.PW_CHANNEL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },

  projects: [
    {
      name: 'api',
      testMatch: '**/*.api.e2e.js',
    },
    {
      name: 'ui',
      testMatch: '**/*.ui.e2e.js',
      use: {
        // A pause before every action, for watching runs (npm run test:e2e:ui:headed). Off by default.
        launchOptions: { slowMo: Number(process.env.SLOWMO || 0) },
      },
    },
  ],

  webServer: {
    command: 'node server-harness.js',
    port: Number(process.env.E2E_PORT) || 3210,
    reuseExistingServer: false,
    timeout: 10_000,
  },
};

module.exports = config;
