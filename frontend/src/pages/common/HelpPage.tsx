import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, LifeBuoy, Siren } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { t, msg } from '../../i18n';

type QA = { q: string; a: string };

const COMMON: QA[] = [
  { q: msg('I did not get my sign-in code.'), a: msg('Codes are sent by email only. Check your spam folder, wait a minute, then tap "Send a new code". Accounts without an email need MediVault support to add one.') },
  { q: msg('Can I use Bangla?'), a: msg('Yes. Switch language from the button at the top or under More.') },
];

const BY_ROLE: Record<string, QA[]> = {
  PATIENT: [
    { q: msg('How do I share my records with a doctor?'), a: msg('On Home, create a QR pass, choose what it covers and show it to the doctor. It ends after 30 minutes and you can revoke it under More → Sharing history.') },
    { q: msg('Why does a new medicine have no reminders?'), a: msg('Medicines from a prescription or a document wait for you to confirm them. Reminders start after you confirm.') },
    { q: msg('The details read from my document are wrong.'), a: msg('Open the record and choose "Review & confirm" (or "Edit fields"). The original is never changed.') },
    { q: msg('Who decides when a reading is dangerous?'), a: msg('MediVault uses general ranges. Your doctor can set personal ranges during a visit. See them on the Alerts page.') },
    { q: msg('How do I manage a child\'s or parent\'s health?'), a: msg('Add them under More → Family profiles, then pick them in "Viewing" at the top.') },
  ],
  DOCTOR: [
    { q: msg('Why can\'t I see patient records?'), a: msg('Your BM&DC registration must be approved by a MediVault administrator first, and the patient must share a QR pass with you.') },
    { q: msg('How do I change a patient\'s alert ranges?'), a: msg('During the consultation (after scanning their pass), open the Alert ranges tab. Emergency levels can only be made more sensitive.') },
  ],
  ASSISTANT: [
    { q: msg('Why is my desk not active?'), a: msg('A MediVault administrator approves your desk after your clinic confirms you. Use "Check again" on the desk page.') },
    { q: msg('A patient has no email.'), a: msg('You can add an optional email when registering a new walk-in patient so they can sign in later and get token messages. Otherwise tell them their token in person.') },
  ],
};

/** Help (Designs P34f–g): short answers for the signed-in role, plus emergency and contact. */
export const HelpPage: React.FC = () => {
  const { user } = useAuth();
  const role = user?.role === 'ADMIN' ? 'ASSISTANT' : user?.role || 'PATIENT';
  const base = role === 'DOCTOR' ? '/doctor' : role === 'PATIENT' ? '/patient' : '/assistant';
  const items = [...(BY_ROLE[role] || []), ...COMMON];
  return (
    <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <Link to={`${base}/more`} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('More')}
      </Link>
      <h1 className="text-page-title text-slate-900 flex items-center gap-2">
        <LifeBuoy className="w-6 h-6 text-medivault-primary" /> {t('Help')}
      </h1>
      {role === 'PATIENT' && (
        <p className="p-3 rounded-card border border-rose-200 bg-rose-50 text-rose-900 text-secondary flex items-start gap-2">
          <Siren className="w-5 h-5 shrink-0" /> {t('In an emergency call 999 or go to the nearest hospital. MediVault is not an emergency service.')}
        </p>
      )}
      <section className="bg-white rounded-card border border-slate-200 divide-y divide-slate-100">
        {items.map((it) => (
          <details key={it.q} className="p-4 group">
            <summary className="cursor-pointer text-body font-semibold text-slate-900 list-none flex justify-between gap-2">
              {t(it.q)} <span className="text-slate-400 group-open:rotate-180 transition">⌄</span>
            </summary>
            <p className="mt-2 text-secondary text-slate-700">{t(it.a)}</p>
          </details>
        ))}
      </section>
      <section className="bg-white rounded-card border border-slate-200 p-5">
        <h2 className="text-card-title text-slate-900">{t('Still need help?')}</h2>
        <p className="text-body text-slate-700">{t('Contact MediVault support at')} <strong>{t('[support email]')}</strong>.</p>
      </section>
    </main>
  );
};
