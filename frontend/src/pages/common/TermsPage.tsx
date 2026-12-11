import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Shield, AlertTriangle } from 'lucide-react';
import { t, getLanguage } from '../../i18n';

/** Keep in step with backend apps/accounts/terms.py CURRENT_TERMS_VERSION. */
export const TERMS_VERSION = '2026-12';

type Section = { title: string; points: string[] };

/*
 * Same wording as docs/legal/terms-and-privacy-draft.md (without the notes for counsel).
 * Placeholders in [brackets] are filled in once the lawyer-approved text arrives; then bump
 * TERMS_VERSION here and CURRENT_TERMS_VERSION in the backend so everyone accepts the new text.
 */
const TERMS: Section[] = [
  { title: '1. Who we are', points: ['MediVault is operated by [company legal name], [registered address], Bangladesh. Contact: [support email].'] },
  {
    title: '2. What MediVault is',
    points: [
      'MediVault helps you keep your health records, medicines and readings in one place, share them with a doctor you choose, and use clinic queues. Doctors can view what you share and write prescriptions; clinic assistants manage waiting queues.',
    ],
  },
  {
    title: '3. What MediVault is not',
    points: [
      'Not a medical service. MediVault does not diagnose, treat or give medical advice. Always follow your doctor’s advice.',
      'Not an emergency service. If you or someone you care for is severely unwell, call 999 or go to the nearest hospital. Do not wait for an app warning.',
      'Automatic warnings are general. When a reading is outside the normal range, the app shows a warning. By default these are general population ranges; a doctor may set different ranges for you during a consultation. Warnings can be wrong or late (for example, if a reading was entered incorrectly) and are not a substitute for medical care.',
      'AI can be wrong. Details read from your documents and answers to questions are produced by AI. Check them against the original and ask your doctor before acting on them.',
    ],
  },
  {
    title: '4. Your account',
    points: [
      'You need a name, a Bangladesh mobile number and an email address. Sign-in codes are sent to your email; keep access to your email secure.',
      'You must be at least [18] years old to create an account. A parent or guardian may manage a child’s records through a family profile.',
      'Keep your information accurate. You are responsible for activity on your account.',
    ],
  },
  {
    title: '5. Family profiles',
    points: [
      'You may add up to 8 family profiles and manage their records. Only add someone if you are legally allowed to manage their health information or they have agreed.',
    ],
  },
  {
    title: '6. Sharing with doctors',
    points: [
      'A doctor sees your records only when you share them with a QR pass. You choose what is included. A pass lasts 30 minutes and you can revoke it at any time.',
      'Each time a doctor opens your shared records, it is logged and you are notified.',
      'Prescriptions a doctor writes during the consultation are added to your records. The doctor, not MediVault, is responsible for their content.',
    ],
  },
  {
    title: '7. Doctors and clinic staff',
    points: [
      'Doctor accounts require a valid BM&DC registration and are approved by a MediVault administrator before the doctor can see patient records, write prescriptions or set personal alert ranges. Clinic assistant accounts are approved by an administrator before they can use a clinic desk.',
      'Doctors remain fully responsible for their clinical decisions. Clinic staff see only what they need to run the queue (name, token, appointment).',
    ],
  },
  {
    title: '8. Acceptable use',
    points: [
      'Do not use another person’s account or records without permission, upload content you have no right to upload, try to access data that is not shared with you, disrupt the service, or use MediVault for anything unlawful.',
    ],
  },
  {
    title: '9. Availability and changes',
    points: ['We may change, suspend or stop parts of the service. If these terms change, you will be asked to accept the new version before you continue.'],
  },
  { title: '10. Ending your account', points: ['You can stop using MediVault at any time and ask us to close your account. We may suspend accounts that break these terms or put others at risk.'] },
  { title: '11. Liability', points: ['[To be completed after legal review.]'] },
  { title: '12. Governing law', points: ['These terms are governed by the laws of Bangladesh. [Jurisdiction to be confirmed.]'] },
];

const PRIVACY: Section[] = [
  {
    title: '1. What we collect',
    points: [
      'Account: name, mobile number, email, role, language, and which version of these terms you accepted and when.',
      'Health information you add: uploaded documents and the details read from them, medicines and doses, readings (blood glucose, blood pressure, pulse, weight), symptoms, family profiles.',
      'Information created while you use MediVault: prescriptions from your doctors, appointments and queue tokens, danger alerts and when they were seen, sharing passes and the log of which doctor opened what and when, personal alert ranges your doctor set, notifications.',
      'Doctors: BM&DC registration number, specialty, clinic affiliations.',
      'Technical: basic security and error logs.',
    ],
  },
  {
    title: '2. Why we use it',
    points: [
      'To run your account, store and show your records, show warnings and reminders, let you share with doctors, run clinic queues, keep the service secure and meet legal obligations. We do not sell your information or use it for advertising.',
    ],
  },
  {
    title: '3. Who can see it',
    points: [
      'You, while signed in, and the family profiles you manage.',
      'A doctor: only what you share with an active QR pass, plus what that doctor wrote for you.',
      'Clinic staff: only queue information.',
      'MediVault administrators: only when needed to run, secure or support the service.',
      'Service providers that process data for us, and authorities where the law requires it.',
      'Original documents are never published as public links.',
    ],
  },
  {
    title: '4. Service providers and AI',
    points: [
      'To read documents and answer questions, document text and images are sent to AI providers — currently OpenAI and Google Cloud Vision — which return the result to MediVault.',
      'Emails are sent through [email provider]; the service is hosted by [hosting provider]. Some providers process data outside Bangladesh.',
    ],
  },
  {
    title: '5. Messages we send',
    points: [
      'Sign-in codes are sent by email. Notices (new prescriptions, danger-range readings, document results, serial tokens, follow-up reminders) appear in the app, and some are also emailed. MediVault does not currently send SMS.',
    ],
  },
  {
    title: '6. How long we keep it',
    points: ['While your account is open. When you delete a record, its original file and extracted details are removed. [Retention periods to be confirmed.]'],
  },
  {
    title: '7. Security',
    points: ['Connections are encrypted (HTTPS), access is limited by role, sharing passes expire and doctors’ access is logged. Tell us at [security email] if you suspect a problem.'],
  },
  {
    title: '8. Your choices',
    points: [
      'See, correct and delete your records and family profiles in the app, and revoke any sharing pass.',
      'Ask for a copy of your information, or for your account to be closed and deleted, by contacting [support email].',
    ],
  },
  { title: '9. Children', points: ['Children’s records are managed by a parent or guardian through a family profile.'] },
  { title: '10. Changes', points: ['We will show the new version in the app and ask you to accept it before you continue.'] },
];

const Part: React.FC<{ id: string; heading: string; sections: Section[] }> = ({ id, heading, sections }) => (
  <section aria-labelledby={id} className="space-y-3">
    <h2 id={id} className="text-section text-slate-900">{heading}</h2>
    {sections.map((s) => (
      <div key={s.title} className="bg-white rounded-card border border-slate-200 p-5">
        <h3 className="text-card-title text-slate-900 mb-2">{s.title}</h3>
        <ul className="list-disc pl-5 space-y-1.5 text-body text-slate-700">
          {s.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    ))}
  </section>
);

/** Terms of use & privacy notice (design P03b/P03g). Public. */
export const TermsPage: React.FC = () => (
  <div className="min-h-screen bg-medivault-background">
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <Link to="/" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('Back')}
      </Link>
      <header className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-medivault-primary text-white flex items-center justify-center shrink-0">
          <Shield className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-page-title text-slate-900">{t('Terms of use & Privacy notice')}</h1>
          <p className="text-caption text-slate-500">{t('Version {0}', TERMS_VERSION)}</p>
        </div>
      </header>

      <div className="flex gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50 text-secondary text-amber-900">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <span>{t('Draft wording under legal review. Items in [brackets] will be completed in the final version.')}</span>
      </div>

      {getLanguage() === 'bn' && (
        <p className="p-3 rounded-xl border border-slate-200 bg-white text-secondary text-slate-700">
          {t('The legal text below is in English only for now. A Bangla version will be added after legal review; until then the English text applies.')}
        </p>
      )}

      <nav aria-label={t('On this page')} className="flex gap-4 text-label">
        <a href="#terms-heading" className="text-medivault-primaryDark hover:underline">{t('Terms of use')}</a>
        <a href="#privacy-heading" className="text-medivault-primaryDark hover:underline">{t('Privacy notice')}</a>
      </nav>

      {/* The legal wording stays English until counsel approves a Bangla version. */}
      <div lang="en" className="space-y-6">
        <Part id="terms-heading" heading={t('Part A — Terms of use')} sections={TERMS} />
        <Part id="privacy-heading" heading={t('Part B — Privacy notice')} sections={PRIVACY} />
      </div>
    </main>
  </div>
);
