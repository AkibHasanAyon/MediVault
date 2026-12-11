import fs from 'node:fs';
import { test as setup } from '@playwright/test';
import { ACCOUNTS, apiLogin, storageFor, type Role } from './fixtures';
import { AUTH_DIR } from './env';

/**
 * Sign each seeded role in once and save the browser session, so the flow tests start signed in.
 * (The login screen itself is tested in login.spec.ts with its own account.)
 */
for (const role of ['patient', 'doctor', 'assistant'] as Role[]) {
  setup(`sign in as ${role}`, async ({ page, request }) => {
    const session = await apiLogin(request, ACCOUNTS[role].email);
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    await page.goto('/login');
    await page.evaluate((s) => {
      localStorage.setItem('access_token', s.access);
      localStorage.setItem('refresh_token', s.refresh);
      localStorage.setItem('user', JSON.stringify(s.user));
    }, session);
    await page.context().storageState({ path: storageFor(role) });
  });
}
