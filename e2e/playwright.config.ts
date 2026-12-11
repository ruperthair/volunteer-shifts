import { defineConfig } from '@playwright/test';

// Locally, set PW_TEST_CONNECT_WS_ENDPOINT to use a browser in Docker (see README); CI installs Chromium itself.
export default defineConfig({
  testDir: 'tests',
  workers: 1, // one shared table and outbox
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', timezoneId: 'Europe/London' },
  webServer: { command: 'node server.ts', url: 'http://127.0.0.1:4173/api/health', reuseExistingServer: !process.env.CI, stdout: 'pipe' },
});
