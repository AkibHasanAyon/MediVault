import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pill, BellRing, AlertTriangle } from 'lucide-react';
import { MedicationTodayCard } from '../../components/patient/MedicationTodayCard';
import { EmptyState, ErrorRetry, LoadingBlock, ProvenanceBadge, medicationProvenance } from '../../components/common/States';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { medicationsApi, Medication, TodayMedicationsResponse } from '../../api/medications';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';

/** Patient Medications (Designs P20–P21d): today's doses, medicines to review, active list. */
export const PatientMedicationsPage: React.FC = () => {
  const { showToast } = useToast();
  const [schedule, setSchedule] = useState<TodayMedicationsResponse | null>(null);
  const [meds, setMeds] = useState<Medication[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [reviewing, setReviewing] = useState<Medication | null>(null);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    const [sched, list] = await Promise.allSettled([medicationsApi.getTodaySchedule(), medicationsApi.getActiveMedications()]);
    if (sched.status === 'fulfilled') setSchedule(sched.value);
    if (list.status === 'fulfilled') setMeds(list.value);
    setError(
      sched.status === 'rejected' || list.status === 'rejected'
        ? getApiErrorMessage(sched.status === 'rejected' ? sched.reason : (list as PromiseRejectedResult).reason, 'Your medicines could not be loaded.')
        : null,
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const retry = async () => {
    setRetrying(true);
    await load();
    setRetrying(false);
  };

  const confirmMedicine = async () => {
    if (!reviewing) return;
    setConfirming(true);
    try {
      await medicationsApi.confirmReview(reviewing.id);
      showToast(`${reviewing.name} confirmed. Its reminders are now on.`);
      setReviewing(null);
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not confirm this medicine.'), 'error');
    } finally {
      setConfirming(false);
    }
  };

  // The list endpoint also returns family members' medicines; this page is the account holder's own.
  const own = (meds || []).filter((m) => !m.family_member);
  const pending = own.filter((m) => m.review_status === 'PENDING_REVIEW');
  const active = own.filter((m) => m.is_active && m.review_status === 'CONFIRMED');
  const refillSoon = active.filter((m) => m.refill_alert);

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <h1 className="text-page-title text-slate-900">Medications</h1>
      {error && <ErrorRetry message={error} onRetry={retry} retrying={retrying} />}

      {refillSoon.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-card p-4 sm:p-5" aria-labelledby="refill-h">
          <h2 id="refill-h" className="text-card-title text-amber-900">Refill soon ({refillSoon.length})</h2>
          <ul className="mt-2 space-y-1">
            {refillSoon.map((m) => (
              <li key={m.id} className="text-secondary text-amber-900">
                <Link to={`/patient/medications/${m.id}`} className="font-semibold underline">
                  {m.name} {m.strength}
                </Link>{' '}
                — {m.refill_remaining_doses} doses left, about {m.refill_days_remaining} day{m.refill_days_remaining === 1 ? '' : 's'}
                {m.refill_runs_out_on ? ` (runs out around ${new Date(`${m.refill_runs_out_on}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })})` : ''}
              </li>
            ))}
          </ul>
          <p className="text-caption text-amber-900 mt-2">A supply reminder, not a prescription renewal. Ask your doctor if you need a new prescription.</p>
        </section>
      )}

      {pending.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-card p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            <div>
              <h2 className="text-card-title text-amber-900">Waiting for your review ({pending.length})</h2>
              <p className="text-secondary text-amber-900/80">
                These medicines came from a prescription or an uploaded document. Check each one against what your doctor
                told you. Reminders start only after you confirm.
              </p>
            </div>
          </div>
          <ul className="space-y-2">
            {pending.map((m) => (
              <li key={m.id} className="bg-white rounded-xl border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-body font-semibold text-slate-900">
                    {m.name} {m.strength}
                    <span className="ml-2 font-mono text-secondary text-medivault-primaryDark">{m.dosage_pattern}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <ProvenanceBadge kind={medicationProvenance(m.provenance, m.review_status)} />
                    {m.generic_name && <span className="text-caption text-slate-500">Generic: {m.generic_name}</span>}
                  </div>
                </div>
                <button
                  onClick={() => setReviewing(m)}
                  className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
                >
                  Review &amp; confirm
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1">
          <MedicationTodayCard scheduleData={schedule} onRefresh={load} />
        </div>
        <section className="lg:col-span-2 bg-white rounded-card border border-slate-200 p-4 sm:p-6">
          <h2 className="text-section text-slate-900 flex items-center gap-2 mb-4">
            <Pill className="w-5 h-5 text-medivault-primary" /> Active medicines
          </h2>
          {meds === null && !error ? (
            <LoadingBlock />
          ) : active.length === 0 ? (
            <EmptyState
              title="No confirmed medicines yet"
              description="Medicines appear here after your doctor prescribes them in MediVault or you confirm ones found in your documents."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {active.map((m) => (
                <li key={m.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link to={`/patient/medications/${m.id}`} className="text-body font-semibold text-slate-900 hover:underline">
                      {m.name} {m.strength}
                      <span className="ml-2 font-mono text-secondary text-medivault-primaryDark">{m.dosage_pattern}</span>
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <ProvenanceBadge kind={medicationProvenance(m.provenance, m.review_status)} />
                      {m.generic_name && <span className="text-caption text-slate-500">Generic: {m.generic_name}</span>}
                      <span className="text-caption text-slate-500">Since {m.start_date}</span>
                    </div>
                  </div>
                  <div className="text-right text-caption text-slate-500">
                    {m.reminders && m.reminders.filter((r) => r.is_enabled).length > 0 && (
                      <span className="flex items-center justify-end gap-1">
                        <BellRing className="w-3.5 h-3.5" />
                        {m.reminders
                          .filter((r) => r.is_enabled)
                          .map((r) => r.reminder_time.slice(0, 5))
                          .join(', ')}
                      </span>
                    )}
                    {m.supply_tracked ? (
                      <span className={`block ${m.refill_alert ? 'text-amber-700 font-semibold' : ''}`}>
                        {m.refill_remaining_doses} doses left
                        {m.refill_days_remaining != null ? ` · about ${m.refill_days_remaining} day${m.refill_days_remaining === 1 ? '' : 's'}` : ''}
                        {m.refill_alert ? ' — refill soon' : ''}
                      </span>
                    ) : (
                      <Link to={`/patient/medications/${m.id}`} className="block text-medivault-primaryDark hover:underline">
                        Supply not tracked — set it
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ConfirmDialog
        isOpen={!!reviewing}
        title="Confirm this medicine?"
        confirmLabel="Confirm and start reminders"
        busy={confirming}
        onConfirm={confirmMedicine}
        onCancel={() => setReviewing(null)}
      >
        {reviewing && (
          <div className="space-y-2">
            <p className="font-semibold text-slate-900">
              {reviewing.name} {reviewing.strength} — <span className="font-mono">{reviewing.dosage_pattern}</span>
            </p>
            <ProvenanceBadge kind={medicationProvenance(reviewing.provenance, reviewing.review_status)} />
            <p className="text-secondary text-slate-600">
              Confirm only if this matches your prescription. If anything looks wrong, do not confirm — check with your
              doctor or pharmacist first.
            </p>
          </div>
        )}
      </ConfirmDialog>
    </main>
  );
};
