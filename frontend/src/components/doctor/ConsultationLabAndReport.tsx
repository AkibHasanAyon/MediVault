import React, { useEffect, useState } from 'react';
import { FlaskConical, FileDown } from 'lucide-react';
import { labsApi, LabOrder } from '../../api/labs';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, msg, dateLocale } from '../../i18n';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const STATUS: Record<LabOrder['status'], string> = {
  ORDERED: msg('Waiting for result'),
  RESULT_LINKED: msg('Result attached — review'),
  REVIEWED: msg('Reviewed'),
  CANCELLED: msg('Cancelled'),
};

/** Order tests during the consultation (Design D07a). Testing happens outside MediVault. */
export const LabOrdersPanel: React.FC<{ patientId: string; patientName: string }> = ({ patientId, patientName }) => {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<LabOrder[] | null>(null);
  const [tests, setTests] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setOrders(await labsApi.doctorOrders('all', patientId));
    } catch {
      setOrders([]);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await labsApi.order(patientId, tests, notes);
      setTests('');
      setNotes('');
      showToast(t('Tests recorded for {0}. They are notified to upload and attach the result.', patientName));
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('The order could not be saved.')), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={save} className="space-y-3">
        <label className="block">
          <span className="text-caption text-slate-600">{t('Tests to do (one per line)')}</span>
          <textarea value={tests} onChange={(e) => setTests(e.target.value)} rows={3} placeholder={t('Lipid profile\nHbA1c')} className="w-full px-3 py-2 border border-slate-300 rounded-xl text-body" />
        </label>
        <label className="block">
          <span className="text-caption text-slate-600">{t('Instructions for the patient (optional)')}</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder={t('e.g. fasting 10 hours')} className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-body" />
        </label>
        <p className="text-caption text-slate-500">{t('Testing happens outside MediVault — no lab is booked. The patient attaches the report here when they have it, and you are notified.')}</p>
        <button type="submit" disabled={saving || !tests.trim()} className="inline-flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:bg-medivault-disabled disabled:text-medivault-disabledText">
          <FlaskConical className="w-4 h-4" /> {saving ? t('Saving…') : t('Save order & notify patient')}
        </button>
      </form>
      <div>
        <h3 className="text-label text-slate-800 mb-1">{t('Your orders for {0}', patientName)}</h3>
        {orders === null ? (
          <p className="text-caption text-slate-500">{t('Loading…')}</p>
        ) : orders.length === 0 ? (
          <p className="text-caption text-slate-500">{t('None yet.')}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {orders.map((o) => (
              <li key={o.id} className="py-2 text-secondary">
                <span className="font-semibold text-slate-900">{o.tests.join(', ')}</span> · {new Date(o.ordered_at).toLocaleDateString(dateLocale())} · {t(STATUS[o.status] || o.status)}
                {o.result ? t(' · result: {0} ({1})', o.result.title, o.result.document_date) : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** Patient report builder (Design D13): what this pass shares, for a chosen period, as a PDF. */
export const PatientReportPanel: React.FC<{ patientId: string; patientName: string }> = ({ patientId, patientName }) => {
  const { showToast } = useToast();
  const today = new Date();
  const ninety = new Date();
  ninety.setDate(today.getDate() - 89);
  const [start, setStart] = useState(iso(ninety));
  const [end, setEnd] = useState(iso(today));
  const [busy, setBusy] = useState(false);

  const build = async () => {
    setBusy(true);
    try {
      await labsApi.buildReport(patientId, start, end);
      showToast(t('Report downloaded. Building it was recorded in the patient\'s access log.'));
    } catch (err) {
      showToast(getApiErrorMessage(err, t('The report could not be built.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-secondary text-slate-700">
        {t('A PDF for {0} with only what this pass shares: readings (last 90 days at most), confirmed medicines, shared records with their values, and your prescriptions — within the period you choose. No other family data.', patientName)}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="text-caption text-slate-600">{t('From')}</span>
          <input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} className="block px-3 min-h-touch border border-slate-300 rounded-xl text-body" />
        </label>
        <label className="block">
          <span className="text-caption text-slate-600">{t('To')}</span>
          <input type="date" value={end} min={start} max={iso(today)} onChange={(e) => setEnd(e.target.value)} className="block px-3 min-h-touch border border-slate-300 rounded-xl text-body" />
        </label>
        <button type="button" onClick={build} disabled={busy} className="inline-flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-60">
          <FileDown className="w-4 h-4" /> {busy ? t('Building…') : t('Build PDF')}
        </button>
      </div>
    </div>
  );
};
