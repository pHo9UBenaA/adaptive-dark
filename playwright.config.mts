import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test/e2e',
  forbidOnly: Boolean(process.env.CI),
  projects: [{ name: 'chromium' }],
});
