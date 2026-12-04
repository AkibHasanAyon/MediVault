import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BellRing, Pill, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { ErrorRetry, LoadingBlock, ProvenanceBadge, medicationProvenance, EmptyState } from '../../components/common/States';
import { medicationsApi, Medication, DoseLog, MedicationAdherenceStats } from '../../api/medications';
import { prescriptionsApi } from '../../api/prescriptions';
import { getApiErrorMessage } from '../../utils/apiError';
import { ReminderTimesEditor } from '../../components/patient/ReminderTimesEditor';
import { SupplyEditor } from '../../components/patient/SupplyEditor';

const ACTION_LABEL: Record<DoseLog['action'], { label: string; cls: string; Icon: React.FC<{ className?: string }> }> = {
  TAKEN: { label: 'Taken', cls: 'text-emerald-700', Icon: CheckCircle2 },
  SKIPPED: { label: 'Skipped', cls: 'text-rose-700', Icon: XCircle },
  SNOOZED: { label: 'Snoozed', cls: 'text-amber-700', Icon: Clock },
};

/** One medicine: source, schedule, 30-day adherence with denominators, and its dose log (Designs P20a–P21d). */
export const PatientMedicationDetailPage: React.FC = () => {
  const { medicationId = '' } = useParams();
  const [med, setMed] = useState<Medication | null>(null);
  const [stats, setStats] = useState<MedicationAdherenceStats | null>(null);
  const [history, setHistory] = useState<DoseLog[] | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const m = await medicationsApi.getMedication(medicationId);
      setMed(m);
      setError(null);
      const [st, hi] = await Promise.allSettled([medicationsApi.getAdherence(medicationId, 30), medicationsApi.getHistory(medicationId, 30)]);
      setStats(st.status === 'fulfilled' ? st.value : null);
      setHistory(hi.status === 'fulfilled' ? hi.value : []);
      if (m.source_prescription) {
        prescriptionsApi
          .getPrescription(m.source_prescription)
          .then((rx) => setSource(`Prescribed by ${rx.doctor_name} on ${new Date(rx.created_at).toLocaleDateString()}${rx.diagnosis ? ` for ${rx.diagnosis}` : ''}`))
          .catch(() => setSource('From a MediVault prescription'));
      } else if (m.source_document) {
        setSource('Found in a document you uploaded');
      } else {
        setSource('Added by you');
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'This medicine could not be loaded.'));
    }
  }, [medicationId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <Link to="/patient/medications" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> All medicines
      </Link>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : !med ? (
        <LoadingBlock />
      ) : (
        <>
          <section className="bg-white rounded-card border border-slate-200 p-5 space-y-3">
            <h1 className="text-page-title text-slate-900 flex items-center gap-2">
              <Pill className="w-6 h-6 text-medivault-primary" /> {med.name} {med.strength}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <ProvenanceBadge kind={medicationProvenance(med.provenance, med.review_status)} />
              {med.review_status === 'PENDING_REVIEW' && (
                <span className="text-caption font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
                  Waiting for your review — reminders are off
                </span>
              )}
              {!med.is_active && med.review_status === 'CONFIRMED' && (
                <span className="text-caption font-semibold text-slate-600 bg-slate-100 rounded-full px-2 py-0.5">Stopped</span>
              )}
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-body">
              <div>
                <dt className="text-caption text-slate-500">Dose pattern (morning + noon + night)</dt>
                <dd className="font-mono font-semibold text-slate-900">{med.dosage_pattern}</dd>
              </div>
              {med.generic_name && (
                <div>
                  <dt className="text-caption text-slate-500">Generic name</dt>
                  <dd className="text-slate-900">{med.generic_name}</dd>
                </div>
              )}
              <div>
                <dt className="text-caption text-slate-500">Source</dt>
                <dd className="text-slate-900">{source || '…'}</dd>
              </div>
              <div>
                <dt className="text-caption text-slate-500">Dates</dt>
                <dd className="text-slate-900">
                  From {med.start_date}
                  {med.end_date ? ` to ${med.end_date}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-slate-500">Reminders</dt>
                <dd className="text-slate-900 flex items-center gap-1">
                  <BellRing className="w-4 h-4 text-slate-500" />
                  {(med.reminders || []).filter((r) => r.is_enabled).map((r) => r.reminder_time.slice(0, 5)).join(', ') || 'None'}
                </dd>
              </div>
              <div>
                <dt className="text-caption text-slate-500">Supply</dt>
                <dd className={med.refill_alert ? 'text-amber-800 font-semibold' : 'text-slate-900'}>
                  {med.supply_tracked ? `${med.refill_remaining_doses} doses left${med.refill_alert ? ' — refill soon' : ''}` : 'Not tracked'}
                </dd>
              </div>
            </dl>
          </section>

          {med.review_status === 'CONFIRMED' && med.is_active && <ReminderTimesEditor med={med} onSaved={setMed} />}
          {med.review_status === 'CONFIRMED' && med.is_active && <SupplyEditor med={med} onSaved={setMed} />}

          <section className="bg-white rounded-card border border-slate-200 p-5">
            <h2 className="text-section text-slate-900">Last 30 days</h2>
            {stats && stats.scheduled_doses > 0 ? (
              <>
                <p className="text-body text-slate-900 mt-1">
                  <strong>
                    {stats.taken_count} of {stats.scheduled_doses}
                  </strong>{' '}
                  scheduled doses taken{stats.adherence_percentage != null ? ` (${stats.adherence_percentage}%)` : ''}.
                </p>
                <p className="text-secondary text-slate-600">
                  {stats.skipped_count} skipped · {stats.missed_count} with no entry. Today is not included until the day is over.
                </p>
              </>
            ) : (
              <p className="text-secondary text-slate-600 mt-1">No scheduled doses in this period yet.</p>
            )}
          </section>

          <section className="bg-white rounded-card border border-slate-200 p-5">
            <h2 className="text-section text-slate-900 mb-2">Dose log</h2>
            {history === null ? (
              <LoadingBlock />
            ) : history.length === 0 ? (
              <EmptyState title="No doses logged in the last 30 days" description="Mark doses as Taken or Skipped from Home or Medications." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {history.map((h) => {
                  const a = ACTION_LABEL[h.action];
                  return (
                    <li key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-body">
                      <span className={`flex items-center gap-1.5 font-semibold ${a.cls}`}>
                        <a.Icon className="w-4 h-4" /> {a.label}
                        {h.skip_reason ? <span className="font-normal text-slate-600"> — {h.skip_reason}</span> : null}
                      </span>
                      <span className="text-caption text-slate-500">
                        Dose due {new Date(h.scheduled_time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
};
