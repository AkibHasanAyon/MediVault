import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, ClipboardList } from 'lucide-react';
import { appointmentsApi, Appointment, PreVisitSummary } from '../../api/appointments';
import { ErrorRetry } from '../common/States';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, msg } from '../../i18n';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const STATUS: Record<string, string> = {
  BOOKED: msg('Booked'),
  ARRIVED: msg('Checked in'),
  IN_CONSULTATION: msg('In consultation'),
  COMPLETED: msg('Seen'),
  NO_SHOW: msg('Did not attend'),
};

/**
 * Today's booked appointments with each patient's pre-visit answers (Designs D01/D05, T10.76).
 * Pre-visit answers were sent by the patient to this doctor when they booked, so they are
 * readable here without a QR share; full records still require the patient's QR pass.
 */
export const TodayAppointmentsPanel: React.FC<{ showEmpty?: boolean }> = ({ showEmpty = false }) => {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [intake, setIntake] = useState<Record<string, PreVisitSummary | null | 'error'>>({});

  const load = useCallback(async () => {
    try {
      const all = await appointmentsApi.list();
      const today = todayIso();
      setItems(
        all
          .filter((a) => a.scheduled_date === today && a.status !== 'CANCELLED')
          .sort((a, b) => (a.slot_time || '99').localeCompare(b.slot_time || '99')),
      );
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Today\'s appointments could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (a: Appointment) => {
    if (openId === a.id) {
      setOpenId(null);
      return;
    }
    setOpenId(a.id);
    if (a.pre_summary && intake[a.id] === undefined) {
      try {
        const s = await appointmentsApi.getPreSummary(a.id);
        setIntake((m) => ({ ...m, [a.id]: s }));
      } catch {
        setIntake((m) => ({ ...m, [a.id]: 'error' }));
      }
    }
  };

  if (error) return <ErrorRetry message={error} onRetry={load} />;
  if (!items) return null;
  if (items.length === 0) {
    // In the chamber an empty panel is just noise; the dashboard says so explicitly.
    return showEmpty ? (
      <section className="bg-white rounded-card border border-slate-200 p-4 sm:p-5 text-secondary text-slate-600">
        {t('No booked appointments for today. Walk-ins appear in the chamber queue.')}
      </section>
    ) : null;
  }

  return (
    <section className="bg-white rounded-card border border-slate-200 p-4 sm:p-5">
      <h3 className="text-card-title text-slate-900 flex items-center gap-2 mb-3">
        <CalendarDays className="w-5 h-5 text-medivault-primary" /> {t('Booked for today ({0})', items.length)}
      </h3>
      <ul className="divide-y divide-slate-100">
        {items.map((a) => {
          const s = intake[a.id];
          const [label, ...body] = (s && s !== 'error' ? s.ai_synthesized_brief : '').split('\n');
          return (
            <li key={a.id} className="py-2">
              <button
                onClick={() => toggle(a)}
                aria-expanded={openId === a.id}
                className="w-full flex flex-wrap items-center justify-between gap-2 text-left min-h-touch"
              >
                <span>
                  <span className="block text-body font-semibold text-slate-900">
                    {a.patient_name}
                    {a.family_member_name ? t(' (for {0})', a.family_member_name) : ''}
                  </span>
                  <span className="block text-caption text-slate-500">
                    {a.slot_time ? a.slot_time.slice(0, 5) : t('No time chosen')} · {a.clinic_name} · {t(STATUS[a.status] || a.status)}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-caption text-slate-600">
                  {a.pre_summary ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                      <ClipboardList className="w-3 h-3" /> {t('Pre-visit answers')}
                    </span>
                  ) : (
                    <span className="text-slate-400">{t('No pre-visit answers')}</span>
                  )}
                  {openId === a.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              {openId === a.id && (
                <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-secondary text-slate-700 space-y-2">
                  {!a.pre_summary ? (
                    <p>{t('The patient has not answered the pre-visit questions.')}</p>
                  ) : s === undefined ? (
                    <p>{t('Loading…')}</p>
                  ) : s === 'error' || s === null ? (
                    <p>{t('The answers could not be loaded.')}</p>
                  ) : (
                    <>
                      <p>
                        <strong>{t('Reason:')}</strong> {s.primary_concern}
                      </p>
                      <p>
                        <strong>{t('Symptoms:')}</strong> {s.reported_symptoms}
                      </p>
                      <p>
                        <strong>{t('Medicine side effects:')}</strong> {s.medication_side_effects || t('None reported')}
                      </p>
                      <p className="pt-2 text-caption font-semibold text-slate-600">{label}</p>
                      <p className="whitespace-pre-line">{body.join('\n').trim()}</p>
                      <p className="text-caption text-slate-500">
                        {t('Full records, the brief and prescribing need the patient\'s QR pass.')}
                      </p>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
