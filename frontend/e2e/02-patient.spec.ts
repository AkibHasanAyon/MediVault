import { test, expect, openAs, storageFor } from './fixtures';

test.use({ storageState: storageFor('patient') });

test.describe('Patient', () => {
  test('logs a glucose reading and sees it judged for its context', async ({ page, pageErrors }) => {
    await openAs(page, '/patient');
    await page.getByRole('button', { name: 'Log Glucose' }).click();
    const dialog = page.getByRole('dialog');
    // 7.0 after a meal is normal (< 7.8); judged as fasting it would be high (>= 5.6).
    await dialog.getByPlaceholder('e.g. 5.6').fill('7.0');
    await dialog.locator('select').first().selectOption('POST_MEAL');
    await dialog.getByRole('button', { name: 'Save Vital Reading' }).click();
    await expect(dialog).toBeHidden();

    const card = page.locator('span', { hasText: /^Blood Glucose$/ }).first().locator('xpath=..');
    await expect(card).toContainText('2 h after meal');
    await expect(card).toContainText('Normal');
    await expect(page.getByText('7.0', { exact: true }).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("marks today's dose as taken", async ({ page }) => {
    await openAs(page, '/patient');
    await expect(page.getByText('0 of 2 doses taken today')).toBeVisible();
    await page.getByRole('button', { name: 'Taken' }).first().click();
    await expect(page.getByText('1 of 2 doses taken today')).toBeVisible();
  });

  test('opens a lab report with its extracted values', async ({ page }) => {
    await openAs(page, '/patient/records');
    await page.getByText('Lipid Profile').first().click();
    await expect(page).toHaveURL(/\/patient\/records\/[0-9a-f-]+$/);
    await expect(page.getByText('LDL cholesterol').first()).toBeVisible();
    await expect(page.getByText(/3\.1/).first()).toBeVisible();
  });

  test("a family member's view shows only their records", async ({ page }) => {
    await openAs(page, '/patient/records');
    await expect(page.getByText('Lipid Profile').first()).toBeVisible();
    await page.getByLabel('Whose health records to show').selectOption({ label: 'Ayesha Ahmed (child)' });
    await expect(page.getByText('Lipid Profile')).toHaveCount(0);
    // Back to the account holder for the following tests.
    await page.getByLabel('Whose health records to show').selectOption({ index: 0 });
    await expect(page.getByText('Lipid Profile').first()).toBeVisible();
  });

  test('trends show a chart and every reading', async ({ page }) => {
    await openAs(page, '/patient/trends');
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    await expect(page.getByText('8.4 mmol/L').first()).toBeVisible();
  });
});
