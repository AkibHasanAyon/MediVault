import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PORT, WEB_PORT, DATA_DIR } from './e2e/env';

/**
 * Browser smoke tests (T10.92): `npm run test:e2e`.
 *
 * Playwright starts two throwaway servers and stops them afterwards:
 *  - backend/scripts/e2e_server.py on :8100 with a fresh database in e2e/.data (never db.sqlite3);
 *  - a production build served by `vite preview` on :5180, proxying /api to that backend.
 * They never reuse a server that is already running, so the dev servers on :8000/:3000 are left alone.
 *
 * Browser: the bundled Chromium (`npx playwright install chromium` once), or an installed one with
 * PW_CHANNEL=msedge / chrome. Python: backend/venv if present, otherwise E2E_PYTHON or `python`.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const venvPython = path.join(HERE, '..', 'backend', 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const PYTHON = process.env.E2E_PYTHON || (fs.existsSync(venvPython) ? venvPython : 'python');
const CI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  // The flows share one seeded database (queue, prescriptions): run them in order.
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined },
      dependencies: ['setup'],
    },
  ],
  webServer: [
    {
      command: `"${PYTHON}" ../backend/scripts/e2e_server.py`,
      url: `http://127.0.0.1:${API_PORT}/api/v1/clinics/public/`,
      env: { E2E_DATA_DIR: DATA_DIR, E2E_API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
    },
    {
      command: `npx vite build && npx vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}/login`,
      env: { MEDIVAULT_API_HOST: `127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
