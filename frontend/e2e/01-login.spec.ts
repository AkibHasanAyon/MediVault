import { test, expect, ACCOUNTS, latestCode, otpLogLength } from './fixtures';
import { API } from './env';

test.describe('Sign in', () => {
  test('signed-out visitors are sent to the login page', async ({ page }) => {
    await page.goto('/patient/records');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('patient signs in with mobile number and emailed code', async ({ page, pageErrors }) => {
    await page.goto('/login');
    const before = otpLogLength();
    await page.getByLabel(/Mobile number or email/).fill(ACCOUNTS.login.phone);
    await page.getByRole('button', { name: 'Send code' }).click();

    const code = await latestCode(ACCOUNTS.login.email, before);
    // The code submits itself once all six digits are in.
    // A wrong code first: it must be refused with a clear message.
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 6; i += 1) await page.getByLabel(`Digit ${i + 1}`).fill(wrong[i]);
    await expect(page.getByText(/does not match/i)).toBeVisible();

    for (let i = 0; i < 6; i += 1) await page.getByLabel(`Digit ${i + 1}`).fill(code[i]);
    await expect(page).toHaveURL(/\/patient$/);
    await expect(page.getByText(ACCOUNTS.login.name).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("signing in switches to the account's saved language", async ({ page, pageErrors }) => {
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const before = otpLogLength();
    await page.getByLabel(/Mobile number or email/).fill(ACCOUNTS.bangla.phone);
    await page.getByRole('button', { name: 'Send code' }).click();
    const code = await latestCode(ACCOUNTS.bangla.email, before);
    for (let i = 0; i < 6; i += 1) await page.getByLabel(`Digit ${i + 1}`).fill(code[i]);
    await expect(page).toHaveURL(/\/patient$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.getByRole('link', { name: 'হোম' }).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('server messages follow the language the app asks for', async ({ request }) => {
    const en = await request.get(`${API}/notifications/`);
    const bn = await request.get(`${API}/notifications/`, { headers: { 'Accept-Language': 'bn' } });
    expect((await en.json()).detail).toBe('Authentication credentials were not provided.');
    expect((await bn.json()).detail).toMatch(/[ঀ-৿]/);
  });

  test('an unknown number is offered registration, not an error page', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/Mobile number or email/).fill('01712000999');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByText(/No account found with this mobile number/)).toBeVisible();
  });
});
