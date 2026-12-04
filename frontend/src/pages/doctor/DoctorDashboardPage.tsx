import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope, ClipboardList, ArrowRight, ShieldAlert, Users, CheckCircle2, SkipForward, Activity } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { queueApi, DoctorLiveQueue } from '../../api/queue';
import { prescriptionsApi, PrescriptionSummary } from '../../api/prescriptions';
import { TodayAppointmentsPanel } from '../../components/doctor/TodayAppointmentsPanel';
import { appointmentsApi, FollowUp } from '../../api/appointments';
import { ErrorRetry, LoadingBlock } from '../../components/common/States';
import { getApiErrorMessage } from '../../utils/apiError';

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/** Doctor home (Designs D01): today at a glance, who is next, booked patients, recent prescriptions. */
export const DoctorDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const [queue, setQueue] = useState<DoctorLiveQueue | null>(null);
  const [rx, setRx] = useState<PrescriptionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[] | null>(null);
  const unverified = user?.is_verified_practitioner === false;

  const load = useCallback(async () => {
    const [q, p] = await Promise.allSettled([queueApi.getDoctorLiveQueue(), prescriptionsApi.listPrescriptions()]);
    if (q.status === 'fulfilled') setQueue(q.value);
    if (p.status === 'fulfilled') setRx(p.value);
    appointmentsApi.doctorFollowUpsDue(7).then(setFollowUps).catch(() => setFollowUps([]));
    setError(q.status === 'rejected' ? getApiErrorMessage(q.reason, "Today's queue could not be loaded.") : null);
  }, []);

  useEffect(() => {
    if (!unverified) load();
  }, [load, unverified]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const signedToday = (rx || []).filter((r) => isToday(r.created_at));
  const next = queue?.current_patient || queue?.called_patient || queue?.next_waiting?.[0] || null;
  const nextLabel = queue?.current_patient ? 'In consultation' : queue?.called_patient ? 'Called to chamber' : 'Next in line';

  const stats = queue
    ? [
        { label: 'Waiting', value: queue.stats.waiting_count, Icon: Users },
        { label: 'In consultation', value: queue.stats.in_consultation, Icon: Activity },
        { label: 'Seen today', value: queue.stats.completed_count, Icon: CheckCircle2 },
        { label: 'Skipped', value: queue.stats.skipped_count, Icon: SkipForward },
      ]
    : [];

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="text-page-title text-slate-900">
          {greeting}, {user?.full_name}
        </h1>
        <p className="text-secondary text-slate-500">
          {(user?.clinics || []).map((c) => `${c.name}${c.branch ? `, ${c.branch}` : ''}`).join(' · ') || 'No clinic chamber assigned'}
          {user?.bmdc_number ? ` · BM&DC ${user.bmdc_number}` : ''}
        </p>
      </div>

      {unverified ? (
        <div className="bg-white rounded-card border border-amber-200 p-6 flex items-start gap-3">
          <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />
          <div>
            <h2 className="text-card-title text-slate-900">BM&DC verification pending</h2>
            <p className="text-secondary text-slate-600 mt-1">
              Your queue, patient records and prescribing unlock once an administrator verifies your registration.
            </p>
          </div>
        </div>
      ) : (
        <>
          {error && <ErrorRetry message={error} onRetry={load} />}
          {!queue && !error ? (
            <LoadingBlock label="Loading today…" />
          ) : queue ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {stats.map(({ label, value, Icon }) => (
                  <div key={label} className="bg-white rounded-card border border-slate-200 p-4">
                    <span className="text-caption text-slate-500 flex items-center gap-1">
                      <Icon className="w-3.5 h-3.5" /> {label}
                    </span>
                    <span className="text-numeric text-slate-900 block">{value}</span>
                  </div>
                ))}
              </div>

              <section className="bg-white rounded-card border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-caption text-slate-500">{next ? nextLabel : 'Queue'}</p>
                  {next ? (
                    <p className="text-card-title text-slate-900">
                      <span className="font-mono">{next.token_display}</span> · {next.patient_name}
                    </p>
                  ) : (
                    <p className="text-card-title text-slate-900">No one is waiting right now</p>
                  )}
                </div>
                <Link
                  to="/doctor/chamber"
                  className="flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
                >
                  <Stethoscope className="w-4 h-4" /> Open chamber <ArrowRight className="w-4 h-4" />
                </Link>
              </section>
            </>
          ) : null}

          <TodayAppointmentsPanel showEmpty />

          <section className="bg-white rounded-card border border-slate-200 p-5">
            <h2 className="text-card-title text-slate-900 mb-1">Follow-ups due ({followUps?.length ?? '…'})</h2>
            <p className="text-caption text-slate-500 mb-2">
              Patients whose follow-up date is past or within 7 days and who have not been seen by you since.
            </p>
            {followUps === null ? (
              <LoadingBlock />
            ) : followUps.length === 0 ? (
              <p className="text-secondary text-slate-500">No follow-ups due.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {followUps.map((f) => (
                  <li key={f.prescription_id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="block text-body font-semibold text-slate-900">
                        {f.patient_name}
                        {f.family_member_name ? ` (for ${f.family_member_name})` : ''}
                      </span>
                      <span className="block text-caption text-slate-500">
                        {f.diagnosis} · prescribed {f.prescribed_on}
                        {f.booked_appointment ? ` · booked for ${f.booked_appointment.scheduled_date}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span
                        className={`text-caption font-semibold px-2 py-0.5 rounded-full border ${
                          f.status === 'OVERDUE' ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {f.status === 'OVERDUE' ? `Overdue ${-f.days_until_due}d` : f.days_until_due === 0 ? 'Due today' : `Due in ${f.days_until_due}d`}
                      </span>
                      {f.patient_phone && (
                        <a href={`tel:${f.patient_phone}`} className="text-label text-medivault-primaryDark hover:underline">
                          {f.patient_phone}
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bg-white rounded-card border border-slate-200 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="text-card-title text-slate-900 flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-medivault-primary" /> Prescriptions signed today ({signedToday.length})
              </h2>
              <Link to="/doctor/prescriptions" className="text-label text-medivault-primaryDark hover:underline">
                All prescriptions
              </Link>
            </div>
            {rx === null ? (
              <LoadingBlock />
            ) : signedToday.length === 0 ? (
              <p className="text-secondary text-slate-500">None yet today.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {signedToday.slice(0, 5).map((r) => (
                  <li key={r.id} className="py-2 flex flex-wrap justify-between gap-2 text-body">
                    <span className="font-semibold text-slate-900">{r.patient_name}</span>
                    <span className="text-secondary text-slate-500">
                      {r.diagnosis} · {new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
};
