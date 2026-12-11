import { test, expect, ACCOUNTS, latestCode, otpLogLength } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { API } from './env';

const { deleter } = ACCOUNTS;

async function enterCode(page: Page, code: string) {
  for (let i = 0; i < 6; i += 1) await page.getByLabel(`Digit ${i + 1}`).fill(code[i]);
}

/** First sign-in by password through the API, so no email code is pending when the test signs in again. */
async function signInByPassword(page: Page, request: APIRequestContext) {
  const res = await request.post(`${API}/auth/login/`, {
    data: { phone_number: deleter.phone.replace(/^0/, '+880'), password: deleter.password },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const body = await res.json();
  const tokens = body.data ?? body;
  const profile = await request.get(`${API}/auth/profile/`, { headers: { Authorization: `Bearer ${tokens.access}` } });
  const p = await profile.json();
  await page.goto('/login');
  await page.evaluate(([access, refresh, user]) => {
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    localStorage.setItem('user', user);
  }, [tokens.access, tokens.refresh, JSON.stringify(p.data ?? p)]);
}

async function signIn(page: Page) {
  const before = otpLogLength();
  await page.getByLabel(/Mobile number or email/).fill(deleter.phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await enterCode(page, await latestCode(deleter.email, before));
  await expect(page).toHaveURL(/\/patient$/);
}

test.describe('Delete my account (T10.100)', () => {
  test('a patient asks for deletion with an emailed code, is locked out, and cancels by signing in', async ({ page, request, pageErrors }) => {
    await signInByPassword(page, request);

    await page.goto('/patient/privacy');
    await expect(page.getByRole('heading', { name: 'Delete your account' })).toBeVisible();
    await expect(page.getByText(/Kept without your name/)).toBeVisible();
    await page.getByRole('button', { name: 'Delete my account…' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(deleter.email)).toBeVisible();
    const before = otpLogLength();
    await dialog.getByRole('button', { name: 'Email me a code' }).click();
    // The deletion code is separate from sign-in codes (identifier "delete-account:<email>").
    const code = await latestCode(`delete-account:${deleter.email}`, before);

    // A wrong code is refused and nothing happens.
    await enterCode(page, code === '000000' ? '111111' : '000000');
    await expect(dialog.getByRole('alert')).toContainText(/does not match/i);

    await enterCode(page, code);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(/Your account is locked and will be deleted on/)).toBeVisible();

    // This browser no longer holds a session.
    await page.goto('/patient');
    await expect(page).toHaveURL(/\/login$/);

    // Signing in within 14 days cancels the deletion.
    await signIn(page);
    await expect(page.getByText('Welcome back. Your account deletion was cancelled.')).toBeVisible();
    await expect(page.getByText(deleter.name).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
