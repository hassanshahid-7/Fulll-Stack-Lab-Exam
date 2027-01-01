import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 45_000,
  reporter: [['list'], ['junit', { outputFile: 'test-results/e2e.xml' }]],
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:8080', launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } },
});
