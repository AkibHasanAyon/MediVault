import { test, expect, openAs, storageFor, ACCOUNTS } from './fixtures';

/**
 * QR pass → doctor unlocks → brief → prescription → patient receives it.
 * The patient shows a QR code; a test cannot point a webcam at it, so the doctor uses the
 * scanner's "Enter code" tab with the same pass (the camera decode was verified manually).
 */
test('consultation: QR pass, brief and prescription', async ({ browser, pageErrors }) => {
  // ---- Patient creates a 30-minute pass
  const patientCtx = await browser.newContext({ storageState: storageFor('patient') });
  const patient = await patientCtx.newPage();
  await openAs(patient, '/patient');
  await patient.getByRole('button', { name: 'Consultation QR Pass' }).click();
  const [generated] = await Promise.all([
    patient.waitForResponse((r) => r.url().includes('/sharing/qr/generate/') && r.request().method() === 'POST'),
    patient.getByRole('button', { name: 'Create 30-minute pass' }).click(),
  ]);
  expect(generated.ok()).toBeTruthy();
  const body = await generated.json();
  const pass = (body.data ?? body).qr_payload as string;
  expect(pass).toBeTruthy();
  await expect(patient.getByText('Show this code to your doctor at the chamber.')).toBeVisible();

  // ---- Doctor unlocks it and confirms the identity
  const doctorCtx = await browser.newContext({ storageState: storageFor('doctor') });
  const doctor = await doctorCtx.newPage();
  doctor.on('pageerror', (e) => pageErrors.push(e.message));
  await openAs(doctor, '/doctor/chamber');
  await doctor.getByRole('button', { name: 'Scan Patient QR Pass' }).click();
  await doctor.getByRole('tab', { name: 'Enter code' }).click();
  await doctor.getByPlaceholder(/Paste raw token/).fill(pass);
  await doctor.getByRole('button', { name: 'Authorize & Unlock' }).click();
  await expect(doctor.getByRole('dialog')).toContainText(ACCOUNTS.patient.name);
  await doctor.getByRole('button', { name: 'Open consultation' }).click();

  // ---- Brief and shared records
  await expect(doctor.getByText(ACCOUNTS.patient.name).first()).toBeVisible();
  await expect(doctor.getByRole('tab', { name: /Shared records/ })).toBeVisible();
  await expect(doctor.getByText('Lipid Profile').first()).toBeVisible();

  // ---- Prescription: review, then sign
  await doctor.getByPlaceholder(/Fever for 3 days/).fill('Headache for 2 days');
  await doctor.getByPlaceholder(/Essential Hypertension/).fill('Tension-type headache');
  await doctor.getByRole('button', { name: 'Add First Medicine' }).click();
  await doctor.getByLabel('Brand name').first().fill('Napa');
  await doctor.getByLabel('Generic name').first().fill('Paracetamol');
  await doctor.getByLabel('Strength').first().fill('500mg');
  await doctor.getByLabel('Frequency').first().fill('1+1+1');
  await doctor.getByLabel('Duration in days').first().fill('3');
  await doctor.getByRole('button', { name: 'Sign & Finalize Prescription' }).click();
  const review = doctor.getByRole('dialog');
  await expect(review).toContainText('Napa');
  await expect(review).toContainText('Tension-type headache');
  await review.getByRole('button', { name: 'Sign & send to patient' }).click();
  await expect(doctor.getByText(/Signed and saved to Rahim Ahmed.s record/)).toBeVisible();
  await expect(doctor.getByText(/1 medicine sent to the patient.s list/)).toBeVisible();

  // ---- The patient receives the medicine to confirm
  await patient.goto('/patient/medications');
  await expect(patient.getByText('Napa').first()).toBeVisible();

  expect(pageErrors).toEqual([]);
  await patientCtx.close();
  await doctorCtx.close();
});
