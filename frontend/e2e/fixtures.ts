import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { API, AUTH_DIR, DATA_DIR } from './env';

/** Accounts seeded by backend/scripts/e2e_server.py. */
export const ACCOUNTS = {
  patient: { email: 'patient@e2e.test', phone: '01712000045', name: 'Rahim Ahmed' },
  doctor: { email: 'doctor@e2e.test', phone: '01712000046', name: 'Dr. Nadia Karim' },
  assistant: { email: 'assistant@e2e.test', phone: '01712000047', name: 'Samira Islam' },
  login: { email: 'login@e2e.test', phone: '01712000048', name: 'Karim Uddin' },
  walkIn: { email: 'walkin@e2e.test', phone: '01712000049', name: 'Jamal Hossain' },
  /** Saved language: Bangla. Used only by the language test. */
  bangla: { email: 'bangla@e2e.test', phone: '01712000050', name: 'Salma Begum' },
  /** Asks for its own deletion, then cancels it. Used only by the account-deletion test. */
  deleter: { email: 'deleter@e2e.test', phone: '01712000051', name: 'Nasir Uddin', password: 'e2e-Pass-12345' },
} as const;
export type Role = 'patient' | 'doctor' | 'assistant';

export const storageFor = (role: Role) => path.join(AUTH_DIR, `${role}.json`);

/** The newest login code the test backend issued for this email or phone (it logs them; nothing is sent). */
export async function latestCode(identifier: string, after = 0): Promise<string> {
  const keys = new Set([identifier.toLowerCase(), identifier.replace(/^0/, '+880')]);
  for (let i = 0; i < 50; i += 1) {
    const file = path.join(DATA_DIR, 'otp_log.txt');
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').trim().split('\n') : [];
    const hits = lines.slice(after).filter((l) => keys.has(l.split(' ')[0]));
    if (hits.length) return hits[hits.length - 1].split(' ')[1];
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`No login code was issued for ${identifier}`);
}

export function otpLogLength(): number {
  const file = path.join(DATA_DIR, 'otp_log.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').trim().split('\n').filter(Boolean).length : 0;
}

export interface Session {
  access: string;
  refresh: string;
  user: Record<string, unknown>;
}

/** Sign in through the API (request a code, then verify it). */
export async function apiLogin(request: APIRequestContext, email: string): Promise<Session> {
  const before = otpLogLength();
  const sent = await request.post(`${API}/auth/otp/request/`, { data: { email } });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  const code = await latestCode(email, before);
  const res = await request.post(`${API}/auth/otp/verify/`, { data: { email, otp_code: code } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const body = await res.json();
  const data = body.data ?? body;
  const profile = await request.get(`${API}/auth/profile/`, { headers: { Authorization: `Bearer ${data.access}` } });
  const p = await profile.json();
  return { access: data.access, refresh: data.refresh, user: p.data ?? p };
}

export function readSession(role: Role): Session {
  const state = JSON.parse(fs.readFileSync(storageFor(role), 'utf-8'));
  const items: Array<{ name: string; value: string }> = state.origins[0].localStorage;
  const get = (k: string) => items.find((i) => i.name === k)?.value ?? '';
  return { access: get('access_token'), refresh: get('refresh_token'), user: JSON.parse(get('user') || '{}') };
}

/** Authenticated JSON call to the test backend as a seeded role. */
export async function apiAs(request: APIRequestContext, role: Role, method: 'GET' | 'POST', url: string, data?: unknown) {
  const { access } = readSession(role);
  const res = await request.fetch(`${API}${url}`, { method, data, headers: { Authorization: `Bearer ${access}` } });
  const text = await res.text();
  expect(res.ok(), `${method} ${url} → ${res.status()} ${text.slice(0, 300)}`).toBeTruthy();
  const body = text ? JSON.parse(text) : {};
  return body.data ?? body;
}

/** Collects uncaught page errors so each test can assert the page stayed healthy. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: async ({ page }, provide) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await provide(errors);
  },
});
export { expect };

/** Open a page as a role (uses the session saved by auth.setup.ts). */
export async function openAs(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByRole('navigation', { name: /main navigation|প্রধান/i })).toBeVisible();
}
