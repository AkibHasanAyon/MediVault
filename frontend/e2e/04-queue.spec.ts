import { test, expect, openAs, readSession, storageFor, ACCOUNTS } from './fixtures';

/** Walk-in at the desk → token → doctor calls them → waiting-room screen → consultation finished. */
test('queue: walk-in token, call, display and finish', async ({ browser, pageErrors }) => {
  // ---- Assistant issues a token to an existing patient
  const deskCtx = await browser.newContext({ storageState: storageFor('assistant') });
  const desk = await deskCtx.newPage();
  desk.on('pageerror', (e) => pageErrors.push(e.message));
  await openAs(desk, '/assistant');
  await desk.getByRole('button', { name: 'Issue Serial Token' }).first().click();
  const form = desk.getByRole('dialog');
  await form.getByPlaceholder('01XXXXXXXXX').fill(ACCOUNTS.walkIn.phone);
  await form.getByRole('button', { name: 'Check number' }).click();
  await expect(form).toContainText('Existing MediVault patient');
  await form.locator('form button[type=submit]').click();
  await expect(form.getByText('Serial token issued')).toBeVisible();
  const token = (await form.locator('.font-mono').first().innerText()).trim();
  expect(token).not.toBe('');
  await desk.keyboard.press('Escape');
  await expect(desk.getByText(token).first()).toBeVisible();

  // ---- Doctor calls the next patient
  const doctorCtx = await browser.newContext({ storageState: storageFor('doctor') });
  const doctor = await doctorCtx.newPage();
  doctor.on('pageerror', (e) => pageErrors.push(e.message));
  await openAs(doctor, '/doctor/chamber');
  await doctor.getByRole('button', { name: 'Call Next Serial' }).click();
  await expect(doctor.getByText('Called to chamber')).toBeVisible();
  await expect(doctor.getByText(token).first()).toBeVisible();

  // ---- The waiting-room screen (public) shows the called token
  const clinicId = String(readSession('assistant').user.clinic_id);
  const tvCtx = await browser.newContext();
  const tv = await tvCtx.newPage();
  await tv.goto(`/display/${clinicId}`);
  await expect(tv.getByText(token).first()).toBeVisible();

  // ---- The patient walks in, the doctor finishes; the desk counts them as seen
  await doctor.getByRole('button', { name: 'Patient Entered' }).click();
  await expect(doctor.getByText('In consultation')).toBeVisible();
  await doctor.getByRole('button', { name: 'Finish (Rx)' }).click();
  await doctor.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(doctor.getByText('In consultation')).toHaveCount(0);
  await desk.reload();
  const seen = desk.getByText('Completed (Seen)').locator('xpath=..');
  await expect(seen).toContainText('1');

  expect(pageErrors).toEqual([]);
  await Promise.all([deskCtx.close(), doctorCtx.close(), tvCtx.close()]);
});
