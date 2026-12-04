import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Shield, AlertTriangle } from 'lucide-react';

/** Keep in step with backend apps/accounts/terms.py CURRENT_TERMS_VERSION. */
export const TERMS_VERSION = '2026-12';

const SECTIONS: Array<{ title: string; points: string[] }> = [
  {
    title: 'What MediVault is — and is not',
    points: [
      'MediVault keeps your health records, medicines and readings in one place and helps you share them with your doctor.',
      'It does not diagnose or treat. AI summaries and extracted details can be wrong: check them against the original document and ask your doctor before acting on them.',
      'It is not an emergency service. If you or someone you care for is severely unwell, call 999 or go to the nearest hospital.',
    ],
  },
  {
    title: 'What we store',
    points: [
      'Your name, mobile number, email (if given), and the profile details you enter.',
      'Documents you upload, medicines, doses you mark, readings you log, prescriptions your doctors write in MediVault, and appointment and queue records.',
      'Family profiles you create. Add someone only if you are allowed to manage their health information (for example, your child, or a parent who has agreed).',
    ],
  },
  {
    title: 'Who can see it',
    points: [
      'Only you, while signed in.',
      'A doctor sees your records only when you share them with a QR pass. The pass is time-limited, you can revoke it, and every time a doctor opens your records it is logged and you are notified.',
      'A clinic assistant sees only what is needed to run the waiting queue (name, token, appointment).',
      'Original documents are never public links; they open only for you or a doctor with an active pass.',
    ],
  },
  {
    title: 'AI processing',
    points: [
      'To read documents and answer questions, the text or images are sent to AI service providers (currently OpenAI, and Google Cloud Vision for scanned images). They process them to return a result to MediVault.',
      'AI answers are based on your own records and are marked as AI-generated.',
    ],
  },
  {
    title: 'Messages we send',
    points: [
      'Sign-in codes by SMS or email, and notices such as new prescriptions, danger-range readings, serial tokens and follow-up reminders.',
    ],
  },
  {
    title: 'Your choices',
    points: [
      'You can correct or delete documents, readings and family profiles, and revoke any active sharing pass at any time.',
      'If these terms change, we will ask you to read and accept the new version before you continue.',
    ],
  },
];

/** Terms of use & privacy notice (design P03b/P03g). Public. */
export const TermsPage: React.FC = () => (
  <div className="min-h-screen bg-medivault-background">
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-5">
      <Link to="/" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> Back
      </Link>
      <header className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-medivault-primary text-white flex items-center justify-center shrink-0">
          <Shield className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-page-title text-slate-900">Terms of use &amp; Privacy notice</h1>
          <p className="text-caption text-slate-500">Version {TERMS_VERSION}</p>
        </div>
      </header>

      <div className="flex gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50 text-secondary text-amber-900">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <span>Draft wording. The final text must be reviewed by a lawyer before public launch.</span>
      </div>

      {SECTIONS.map((s) => (
        <section key={s.title} className="bg-white rounded-card border border-slate-200 p-5">
          <h2 className="text-section text-slate-900 mb-2">{s.title}</h2>
          <ul className="list-disc pl-5 space-y-1.5 text-body text-slate-700">
            {s.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  </div>
);
