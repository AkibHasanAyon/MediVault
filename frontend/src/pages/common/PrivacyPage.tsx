import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Lock, Download } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { authApi } from '../../api/auth';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';
import { DeleteAccountSection } from '../../components/patient/DeleteAccountSection';

/** Privacy & your data (Designs P34c–e): who sees what, controls, and how to get or delete data. */
export const PrivacyPage: React.FC = () => {
  const { user } = useAuth();
  const base = user?.role === 'DOCTOR' ? '/doctor' : user?.role === 'PATIENT' ? '/patient' : '/assistant';
  const isPatient = user?.role === 'PATIENT';
  const { showToast } = useToast();
  const [exporting, setExporting] = React.useState(false);
  return (
    <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <Link to={`${base}/more`} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('More')}
      </Link>
      <h1 className="text-page-title text-slate-900 flex items-center gap-2">
        <Lock className="w-6 h-6 text-medivault-primary" /> {t('Privacy & your data')}
      </h1>

      {isPatient && (
        <section className="bg-white rounded-card border border-slate-200 p-5 space-y-2">
          <h2 className="text-card-title text-slate-900">{t('Who can see your records')}</h2>
          <ul className="list-disc pl-5 space-y-1 text-body text-slate-700">
            <li>{t('Only you, while signed in, and the family profiles you manage.')}</li>
            <li>{t('A doctor only through a QR pass you create: you choose what it covers, it ends after 30 minutes, and you can revoke it.')}</li>
            <li>{t('Every time a doctor opens your records it is logged and you get a notice.')}</li>
            <li>{t('Clinic staff see only queue information (name, token, appointment).')}</li>
          </ul>
          <Link to="/patient/sharing" className="inline-block text-label text-medivault-primaryDark hover:underline">
            {t('See your sharing history and who viewed what')}
          </Link>
        </section>
      )}

      <section className="bg-white rounded-card border border-slate-200 p-5 space-y-2">
        <h2 className="text-card-title text-slate-900">{t('AI processing')}</h2>
        <p className="text-body text-slate-700">
          {t('To read documents and answer questions, text and images are sent to AI providers (OpenAI, and Google Cloud Vision for scans). In Ask AI you can choose a general question so that none of your records are used.')}
        </p>
      </section>

      <section className="bg-white rounded-card border border-slate-200 p-5 space-y-2">
        <h2 className="text-card-title text-slate-900">{t('Your data')}</h2>
        <ul className="list-disc pl-5 space-y-1 text-body text-slate-700">
          {isPatient && <li>{t('You can correct or delete records, readings and family profiles at any time in the app.')}</li>}
          {!isPatient && <li>{t('To close your account, contact MediVault support at')} <strong>{t('[support email]')}</strong>.</li>}
        </ul>
        {isPatient && (
          <div className="pt-2">
            <button
              type="button"
              onClick={async () => {
                setExporting(true);
                try {
                  await authApi.downloadExport();
                  showToast(t('Your data was downloaded.'));
                } catch (err) {
                  showToast(getApiErrorMessage(err, t('The export could not be prepared.')), 'error');
                } finally {
                  setExporting(false);
                }
              }}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-60"
            >
              <Download className="w-4 h-4" /> {exporting ? t('Preparing your file…') : t('Download my data')}
            </button>
            <p className="text-caption text-slate-500 mt-1">
              {t('A ZIP with all your records, readings, medicines, prescriptions, sharing history and original files, for you and your family profiles. Keep it private.')}
            </p>
          </div>
        )}
      </section>

      {isPatient && <DeleteAccountSection />}

      <section className="bg-white rounded-card border border-slate-200 p-5 space-y-1">
        <h2 className="text-card-title text-slate-900">{t('Terms & privacy notice')}</h2>
        <p className="text-body text-slate-700">
          {user?.terms_accepted ? t('You accepted version {0}.', user.terms_version_current) : t('You have not accepted the current version yet.')}
        </p>
        <a href="/terms" target="_blank" rel="noreferrer" className="text-label text-medivault-primaryDark hover:underline">
          {t('Read the Terms of use & Privacy notice')}
        </a>
      </section>
    </main>
  );
};
