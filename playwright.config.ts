import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const reportDir = process.env.MX_REPORT_DIR || 'artifacts';
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30000,
  expect: { timeout: 5000 },
  workers: process.env.CI ? 2 : 2,
  outputDir: 'test-results',
  reporter: [
    ['list'],
    [
      'html',
      {
        open: 'never',
        outputFolder: process.env.MX_REPORT_DIR
          ? reportDir + '/html'
          : 'playwright-report',
      },
    ],
    ['json', { outputFile: reportDir + '/playwright.json' }],
    ['junit', { outputFile: reportDir + '/junit.xml' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    launchOptions: process.env.PW_EXECUTABLE_PATH
      ? { executablePath: process.env.PW_EXECUTABLE_PATH }
      : {},
    // Full traces only for synthetic local data; live evidence requires separate explicit consent/configuration.
  },
  projects: [
    {
      name: 'local-api',
      use: { trace: 'retain-on-failure' },
      testMatch: /api\/.*\.spec\.ts/,
    },
    {
      name: 'local',
      testMatch: /local\/.*\.spec\.ts/,
      use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
    },
    {
      name: 'live',
      testMatch: /live\/.*\.spec\.ts/,
      use: {
        trace: 'off',
        screenshot: 'off',
        storageState: process.env.MX_STORAGE_STATE,
      },
    },
  ],
});
