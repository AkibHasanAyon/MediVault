import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import { labsApi, LabOrder } from '../../api/labs';
import { MedicalDocument } from '../../api/documents';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, dateLocale } from '../../i18n';

const d = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/**
 * Tests a doctor asked for (D07a/D11, patient side). Attaching a record as the result lets that
 * doctor open it and review it; it can be detached until the doctor has reviewed it.
 */
export const PatientLabOrders: React.FC<{ documents: MedicalDocument[] }> = ({ documents }) => {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<LabOrder[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      setOrders(await labsApi.mine());
    } catch {
      setOrders([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (!orders || orders.length === 0) return null;

  const act = async (o: LabOrder, fn: () => Promise<LabOrder>, done: string) => {
    setBusy(o.id);
    try {
      await fn();
      showToast(done);
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('That did not work. Please try again.')), 'error');
    } finally {
      setBusy(null);
    }
  };

  const usable = documents.filter((doc) => doc.processing_status !== 'FAILED');

  return (
    <section className="bg-white rounded-card border border-slate-200 p-4 sm:p-5 space-y-3" aria-labelledby="labs-h">
      <h2 id="labs-h" className="text-card-title text-slate-900 flex items-center gap-2">
        <FlaskConical className="w-5 h-5 text-medivault-primary" /> {t('Tests your doctor asked for')}
      </h2>
      <ul className="divide-y divide-slate-100">
        {orders.map((o) => (
          <li key={o.id} className="py-3 space-y-2">
            <p className="text-body text-slate-900">
              <span className="font-semibold">{o.tests.join(', ')}</span>
              <span className="text-secondary text-slate-600"> · {o.doctor_name} · {d(o.ordered_at)}</span>
            </p>
            {o.notes && <p className="text-caption text-slate-600">{t('Instructions: {0}', o.notes)}</p>}
            {o.status === 'ORDERED' && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="block">
                  <span className="text-caption text-slate-600">{t('Attach the result (upload the report first)')}</span>
                  <select
                    value={picked[o.id] || ''}
                    onChange={(e) => setPicked((p) => ({ ...p, [o.id]: e.target.value }))}
                    className="block max-w-xs px-3 min-h-touch border border-slate-300 rounded-xl text-secondary bg-white"
                  >
                    <option value="">{usable.length ? t('Choose a record') : t('No records yet')}</option>
                    {usable.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.title || t('Untitled')} · {doc.document_date}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!picked[o.id] || busy === o.id}
                  onClick={() => act(o, () => labsApi.attach(o.id, picked[o.id]), t('Attached. {0} can now open this record and is notified.', o.doctor_name))}
                  className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
                >
                  {t('Attach')}
                </button>
              </div>
            )}
            {o.status === 'RESULT_LINKED' && o.result && (
              <p className="text-secondary text-slate-700">
                {t('Attached:')}{' '}
                <Link to={`/patient/records/${o.result_document_id}`} className="text-medivault-primaryDark underline">
                  {o.result.title}
                </Link>{' '}{t('· waiting for {0} to review ·', o.doctor_name)}{' '}
                <button type="button" disabled={busy === o.id} onClick={() => act(o, () => labsApi.detach(o.id), t('Detached. The doctor can no longer open it through this order.'))} className="text-rose-700 hover:underline">
                  {t('Detach')}
                </button>
              </p>
            )}
            {o.status === 'REVIEWED' && (
              <p className="text-secondary text-emerald-800">
                {t('Reviewed by {0} on {1}{2}', o.doctor_name, d(o.reviewed_at), o.review_note ? ` — “${o.review_note}”` : '')}
                {o.result_document_id && (
                  <>
                    {' '}
                    ·{' '}
                    <Link to={`/patient/records/${o.result_document_id}`} className="underline">
                      {t('Open the record')}
                    </Link>
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="text-caption text-slate-500">{t('Attaching a record shares only that record with the doctor who asked for the test.')}</p>
    </section>
  );
};
