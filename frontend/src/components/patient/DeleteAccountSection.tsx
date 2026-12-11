import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authApi, DELETION_DUE_KEY } from '../../api/auth';
import { Modal } from '../common/Modal';
import { OtpInput } from '../auth/OtpInput';
import { apiErrorInfo, getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

/**
 * Delete my account (T10.100, design P34). Confirmed with a code sent to the account's email; the
 * account is then locked and deleted after 14 days unless the person signs in again. What is removed
 * and what doctors keep (without the person's name) is listed before anything happens
 * (backend: apps/accounts/deletion.py).
 */
export const DeleteAccountSection: React.FC = () => {
  const { user, endSession } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'confirm' | 'code'>('confirm');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setOpen(false);
    setStep('confirm');
    setCode('');
    setError(null);
  };

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await authApi.requestDeletionCode();
      setStep('code');
    } catch (err) {
      setError(getApiErrorMessage(err, t('The code could not be sent. Please try again.')));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.confirmDeletion(value);
      // This device's sign-in was revoked by the server; forget it here and show when deletion happens.
      sessionStorage.setItem(DELETION_DUE_KEY, res.deletion_due_at);
      endSession();
      navigate('/login', { replace: true, state: { deletionDueAt: res.deletion_due_at } });
    } catch (err) {
      const { body } = apiErrorInfo(err);
      setError(
        body.code === 'OTP_INVALID'
          ? t('That code does not match. {0}', typeof body.attempts_remaining === 'number' ? t('{0} attempt(s) remaining.', body.attempts_remaining) : '').trim()
          : body.code === 'OTP_EXPIRED' || body.code === 'OTP_LOCKED'
            ? t('This code can no longer be used. Send a new code.')
            : getApiErrorMessage(err),
      );
      setCode('');
      setBusy(false);
    }
  };

  return (
    <section className="bg-white rounded-card border border-red-200 p-5 space-y-3" aria-labelledby="delete-account-title">
      <h2 id="delete-account-title" className="text-card-title text-slate-900">{t('Delete your account')}</h2>
      <p className="text-body text-slate-700">
        {t('If you no longer want to use MediVault, you can delete your account. Download your data first if you want a copy.')}
      </p>
      <ul className="list-disc pl-5 space-y-1 text-body text-slate-700">
        <li>{t('Removed: your readings, records and their files, medicines and reminders, Ask AI conversations, monthly reports, QR passes, notices, and the details of your family profiles.')}</li>
        <li>{t('Kept without your name: prescriptions and test requests your doctors wrote, queue tokens, and the log of doctors who opened your records. They stay in the doctors’ records as “Deleted account”.')}</li>
        <li>{t('Your account is locked for 14 days first. Sign in with a code during that time and nothing is deleted.')}</li>
      </ul>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-red-300 text-red-700 text-label hover:bg-red-50"
      >
        <Trash2 className="w-4 h-4" /> {t('Delete my account…')}
      </button>

      <Modal isOpen={open} onClose={close} title={t('Delete your account')}>
        <div className="space-y-4">
          {step === 'confirm' ? (
            <>
              <p className="text-body text-slate-700">
                {t('We will email a 6-digit code to {0}. Enter it on the next step to confirm.', user?.email ?? '')}
              </p>
              <p className="text-secondary text-slate-600">
                {t('Your account is locked at once and deleted after 14 days. You will be signed out on every device.')}
              </p>
            </>
          ) : (
            <>
              <p className="text-body text-slate-700">{t('Enter the code we sent to {0}.', user?.email ?? '')}</p>
              <OtpInput value={code} onChange={setCode} onComplete={(v) => confirm(v)} disabled={busy} invalid={!!error} autoFocus />
            </>
          )}
          {error && <p role="alert" className="text-secondary text-red-700">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" onClick={close} disabled={busy}
              className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700 disabled:opacity-60">
              {t('Keep my account')}
            </button>
            {step === 'confirm' ? (
              <button type="button" onClick={sendCode} disabled={busy}
                className="px-4 min-h-touch rounded-xl bg-red-600 text-white text-label disabled:opacity-60">
                {busy ? t('Sending…') : t('Email me a code')}
              </button>
            ) : (
              <>
                <button type="button" onClick={sendCode} disabled={busy}
                  className="px-4 min-h-touch rounded-xl text-label text-medivault-primaryDark hover:underline disabled:opacity-60">
                  {t('Send a new code')}
                </button>
                <button type="button" onClick={() => confirm()} disabled={busy || code.length !== 6}
                  className="px-4 min-h-touch rounded-xl bg-red-600 text-white text-label disabled:opacity-60">
                  {busy ? t('Deleting…') : t('Delete my account')}
                </button>
              </>
            )}
          </div>
        </div>
      </Modal>
    </section>
  );
};
