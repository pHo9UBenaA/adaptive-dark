import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.spec.ts',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  timeout: process.env.STRESS === 'true' ? 180000 : 60000,
  expect: { timeout: 15000 },
  reporter: process.env.CI ? 'github' : 'list',
  projects: [{ name: 'chromium' }],
});
