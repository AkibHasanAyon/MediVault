import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, CalendarDays, ClipboardList, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { EmptyState, ErrorRetry, LoadingBlock } from '../../components/common/States';
import { appointmentsApi, Appointment, DirectoryClinic, PreVisitSummary, FollowUp } from '../../api/appointments';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { useAuth } from '../../context/AuthContext';
import { t, pl, msg, dateLocale } from '../../i18n';
import { weekdaysLabel } from '../../utils/labels';

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  BOOKED: { label: msg('Booked'), cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  ARRIVED: { label: msg('Checked in'), cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  IN_CONSULTATION: { label: msg('In consultation'), cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  COMPLETED: { label: msg('Completed'), cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CANCELLED: { label: msg('Cancelled'), cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  NO_SHOW: { label: msg('Missed'), cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};
const OPEN_STATUSES = ['BOOKED', 'ARRIVED', 'IN_CONSULTATION'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // keys of the doctor's schedule, not shown

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const sessionDays = (s: string) => s.split(/[,\s/]+/).map((d) => d.slice(0, 3).toLowerCase()).filter(Boolean);

/** Patient appointments and pre-visit intake (Designs P22–P25). */
export const PatientAppointmentsPage: React.FC = () => {
  const { showToast } = useToast();
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [busy, setBusy] = useState(false);
  const [intakeFor, setIntakeFor] = useState<Appointment | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[] | null>(null);
  const [prefill, setPrefill] = useState<BookingPrefill | null>(null);

  const load = useCallback(async () => {
    try {
      setAppointments(await appointmentsApi.list());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your appointments could not be loaded.')));
    }
    appointmentsApi.followUps().then(setFollowUps).catch(() => setFollowUps([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const today = todayIso();
  const sorted = [...(appointments || [])].sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
  const upcoming = sorted.filter((a) => OPEN_STATUSES.includes(a.status) && a.scheduled_date >= today);
  const past = sorted.filter((a) => !upcoming.includes(a)).reverse();

  const cancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await appointmentsApi.cancel(cancelling.id);
      showToast(t('Appointment cancelled.'));
      setCancelling(null);
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not cancel this appointment.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page-title text-slate-900">{t('Appointments')}</h1>
        <button
          onClick={() => {
            setPrefill(null);
            setBookOpen(true);
          }}
          className="flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
        >
          <CalendarPlus className="w-4 h-4" /> {t('Book appointment')}
        </button>
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}
      {appointments === null && !error ? (
        <LoadingBlock label={t('Loading appointments…')} />
      ) : (
        <>
          {followUps && followUps.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-section text-slate-900">{t('Follow-ups your doctors asked for')}</h2>
              {followUps.map((f) => (
                <div
                  key={f.prescription_id}
                  className={`rounded-card border p-4 flex flex-wrap items-start justify-between gap-3 ${
                    f.status === 'OVERDUE' ? 'bg-rose-50 border-rose-200' : f.status === 'DUE_SOON' ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'
                  }`}
                >
                  <div>
                    <p className="text-card-title text-slate-900">
                      {f.doctor_name}
                      {f.family_member_name ? <span className="text-secondary text-slate-600"> {t('· for {0}', f.family_member_name)}</span> : null}
                    </p>
                    <p className="text-secondary text-slate-700">
                      {f.status === 'OVERDUE'
                        ? t('Overdue since {0}', formatDate(f.due_date))
                        : f.status === 'DUE_SOON'
                        ? t('Due {0} (in {1} day{2})', formatDate(f.due_date), f.days_until_due, pl(f.days_until_due))
                        : t('Due {0}', formatDate(f.due_date))}
                    </p>
                    <p className="text-caption text-slate-500">
                      {t('From your visit on {0}{1}{2}', formatDate(f.prescribed_on), f.diagnosis ? ` · ${f.diagnosis}` : '', f.notes ? ` · “${f.notes}”` : '')}
                    </p>
                  </div>
                  {f.booked_appointment ? (
                    <span className="text-label text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1">
                      {t('Booked for {0}', formatDate(f.booked_appointment.scheduled_date))}
                    </span>
                  ) : (
                    <button
                      onClick={() => {
                        setPrefill({ familyMemberId: f.family_member_id, clinicId: f.clinic_id, doctorId: f.doctor_profile_id, date: f.due_date });
                        setBookOpen(true);
                      }}
                      className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
                    >
                      {t('Book follow-up')}
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-section text-slate-900">{t('Upcoming')}</h2>
            {upcoming.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="w-5 h-5" />}
                title={t('No upcoming appointments')}
                description={t('Book a visit with a doctor at a MediVault clinic. You can answer three short questions before the visit so your doctor is prepared.')}
              />
            ) : (
              upcoming.map((a) => (
                <AppointmentCard
                  key={a.id}
                  appointment={a}
                  onIntake={() => setIntakeFor(a)}
                  onCancel={a.status === 'BOOKED' ? () => setCancelling(a) : undefined}
                />
              ))
            )}
          </section>

          {past.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-section text-slate-900">{t('Past and cancelled')}</h2>
              {past.map((a) => (
                <AppointmentCard key={a.id} appointment={a} onIntake={() => setIntakeFor(a)} />
              ))}
            </section>
          )}
        </>
      )}

      <BookAppointmentModal
        prefill={prefill}
        isOpen={bookOpen}
        onClose={() => setBookOpen(false)}
        onBooked={async () => {
          setBookOpen(false);
          showToast(t('Appointment booked.'));
          await load();
        }}
      />
      <PreVisitModal appointment={intakeFor} onClose={() => setIntakeFor(null)} onSaved={load} />
      <ConfirmDialog
        isOpen={!!cancelling}
        title={t('Cancel this appointment?')}
        confirmLabel={t('Cancel appointment')}
        cancelLabel={t('Keep it')}
        tone="danger"
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setCancelling(null)}
      >
        {cancelling && (
          <p>
            {t('{0} at {1} on {2}. The record is kept in your history.', cancelling.doctor_name, cancelling.clinic_name, formatDate(cancelling.scheduled_date))}
          </p>
        )}
      </ConfirmDialog>
    </main>
  );
};

const AppointmentCard: React.FC<{ appointment: Appointment; onIntake: () => void; onCancel?: () => void }> = ({
  appointment: a,
  onIntake,
  onCancel,
}) => {
  const st = STATUS_LABEL[a.status] || { label: a.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  const open = OPEN_STATUSES.includes(a.status);
  return (
    <div className="bg-white rounded-card border border-slate-200 p-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-card-title text-slate-900">
            {a.doctor_name}
            {a.family_member_name ? <span className="text-secondary text-slate-600"> {t('· for {0}', a.family_member_name)}</span> : null}
          </p>
          <span className={`px-2 py-0.5 rounded-full border text-caption font-semibold ${st.cls}`}>{t(st.label)}</span>
        </div>
        <p className="text-secondary text-slate-600">
          {a.doctor_specialty ? `${a.doctor_specialty} · ` : ''}
          {a.clinic_name}
        </p>
        <p className="text-secondary text-slate-900 mt-1 font-medium">
          {formatDate(a.scheduled_date)}
          {a.slot_time ? ` · ${a.slot_time.slice(0, 5)}` : ''}
        </p>
        <p className="text-caption mt-1 flex items-center gap-1 text-slate-500">
          {a.pre_summary ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {t('Pre-visit questions answered')}
            </>
          ) : open ? (
            t('Pre-visit questions not answered yet')
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(open || a.pre_summary) && (
          <button
            onClick={onIntake}
            className="flex items-center gap-1.5 px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700 hover:bg-slate-50"
          >
            <ClipboardList className="w-4 h-4" /> {a.pre_summary ? t('View answers') : t('Answer pre-visit questions')}
          </button>
        )}
        {onCancel && (
          <button onClick={onCancel} className="px-4 min-h-touch rounded-xl border border-rose-200 text-label text-rose-700 hover:bg-rose-50">
            {t('Cancel')}
          </button>
        )}
      </div>
    </div>
  );
};

interface BookingPrefill {
  familyMemberId?: string | null;
  clinicId?: string | null;
  doctorId?: string;
  date?: string;
}

const BookAppointmentModal: React.FC<{ isOpen: boolean; onClose: () => void; onBooked: () => void; prefill?: BookingPrefill | null }> = ({
  isOpen,
  onClose,
  onBooked,
  prefill,
}) => {
  const [directory, setDirectory] = useState<DirectoryClinic[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clinicId, setClinicId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { members, activeId } = useActiveProfile();
  const { user } = useAuth();
  const [forWhom, setForWhom] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setForWhom(prefill?.familyMemberId ?? activeId ?? '');
    setError(null);
    setClinicId('');
    setDoctorId('');
    setDate(prefill?.date && prefill.date >= todayIso() ? prefill.date : '');
    setTime('');
    appointmentsApi
      .directory()
      .then((d) => {
        setDirectory(d);
        setLoadError(null);
        // From a follow-up: pick the same doctor (and clinic, when known and still bookable).
        if (prefill?.doctorId) {
          const clinic =
            d.find((c) => c.id === prefill.clinicId && c.doctors.some((x) => x.doctor_profile_id === prefill.doctorId)) ||
            d.find((c) => c.doctors.some((x) => x.doctor_profile_id === prefill.doctorId));
          if (clinic) {
            setClinicId(clinic.id);
            setDoctorId(prefill.doctorId);
          }
        }
      })
      .catch((err) => setLoadError(getApiErrorMessage(err, t('Clinics could not be loaded.'))));
    // Reset only when the dialog opens; the prefill and viewed person are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const clinic = directory?.find((c) => c.id === clinicId);
  const doctor = clinic?.doctors.find((d) => d.doctor_profile_id === doctorId);
  const offDay = useMemo(() => {
    if (!doctor || !date) return false;
    const day = WEEKDAYS[new Date(`${date}T00:00:00`).getDay()].toLowerCase();
    return !sessionDays(doctor.session_days).includes(day);
  }, [doctor, date]);
  const outsideHours = !!(doctor && time && (time < doctor.session_start_time || time > doctor.session_end_time));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await appointmentsApi.book({
        doctor: doctorId,
        clinic: clinicId,
        scheduled_date: date,
        slot_time: time || null,
        family_member: forWhom || null,
      });
      onBooked();
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not book this appointment.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Book an appointment')}>
      {loadError ? (
        <ErrorRetry message={loadError} />
      ) : directory === null ? (
        <LoadingBlock />
      ) : directory.length === 0 ? (
        <EmptyState title={t('No clinics are taking bookings yet')} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {members.length > 0 && (
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Who is this appointment for?')}</span>
              <select value={forWhom} onChange={(e) => setForWhom(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-xl text-body">
                <option value="">{t('{0} (me)', user?.full_name)}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('Clinic')}</span>
            <select
              required
              value={clinicId}
              onChange={(e) => {
                setClinicId(e.target.value);
                setDoctorId('');
              }}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-body"
            >
              <option value="" disabled>
                {t('Choose a clinic…')}
              </option>
              {directory.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.branch ? `, ${c.branch}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('Doctor')}</span>
            <select
              required
              disabled={!clinic}
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-body disabled:bg-slate-100"
            >
              <option value="" disabled>
                {clinic ? t('Choose a doctor…') : t('Choose a clinic first')}
              </option>
              {clinic?.doctors.map((d) => (
                <option key={d.doctor_profile_id} value={d.doctor_profile_id}>
                  {d.name}
                  {d.specialty ? ` — ${d.specialty}` : ''}
                </option>
              ))}
            </select>
            {doctor && (
              <span className="block text-caption text-slate-500 mt-1">
                {t('Sits {0}, {1}–{2}{3}', weekdaysLabel(doctor.session_days), doctor.session_start_time, doctor.session_end_time, doctor.chamber_number ? t(' · Chamber {0}', doctor.chamber_number) : '')}
              </span>
            )}
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Date')}</span>
              <input
                type="date"
                required
                min={todayIso()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-body"
              />
            </label>
            <label className="block">
              <span className="block text-label text-slate-700 mb-1">{t('Preferred time (optional)')}</span>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-body"
              />
            </label>
          </div>

          {(offDay || outsideHours) && (
            <p className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-secondary flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {t('{0} You can still book, but check with the clinic.', offDay
                  ? t('{0} does not usually sit on this day.', doctor?.name)
                  : t('This time is outside {0}\'s usual session.', doctor?.name))}
              </span>
            </p>
          )}
          {error && <ErrorRetry message={error} />}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700">
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-50"
            >
              {saving ? t('Booking…') : t('Book appointment')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};

const PreVisitModal: React.FC<{ appointment: Appointment | null; onClose: () => void; onSaved: () => void }> = ({
  appointment,
  onClose,
  onSaved,
}) => {
  const [summary, setSummary] = useState<PreVisitSummary | null | undefined>(undefined);
  const [concern, setConcern] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [sideEffects, setSideEffects] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!appointment) return;
    setSummary(undefined);
    setError(null);
    setConcern('');
    setSymptoms('');
    setSideEffects('');
    if (!appointment.pre_summary) {
      setSummary(null);
      return;
    }
    appointmentsApi
      .getPreSummary(appointment.id)
      .then(setSummary)
      .catch((err) => setError(getApiErrorMessage(err, t('Your answers could not be loaded.'))));
  }, [appointment]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointment) return;
    setError(null);
    setSaving(true);
    try {
      setSummary(
        await appointmentsApi.submitPreSummary(appointment.id, {
          primary_concern: concern.trim(),
          reported_symptoms: symptoms.trim(),
          medication_side_effects: sideEffects.trim(),
        }),
      );
      onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not send your answers.')));
    } finally {
      setSaving(false);
    }
  };

  const [briefLabel, ...briefBody] = (summary?.ai_synthesized_brief || '').split('\n');

  return (
    <Modal isOpen={!!appointment} onClose={onClose} title={t('Pre-visit questions')} maxWidth="lg">
      {summary === undefined ? (
        error ? <ErrorRetry message={error} /> : <LoadingBlock />
      ) : summary ? (
        <div className="space-y-4 text-body">
          <p className="text-secondary text-slate-600">{t('These answers were shared with {0} for your visit.', appointment?.doctor_name)}</p>
          <dl className="space-y-3">
            <div>
              <dt className="text-label text-slate-500">{t('Main reason for the visit')}</dt>
              <dd className="text-slate-900">{summary.primary_concern}</dd>
            </div>
            <div>
              <dt className="text-label text-slate-500">{t('Symptoms')}</dt>
              <dd className="text-slate-900">{summary.reported_symptoms}</dd>
            </div>
            <div>
              <dt className="text-label text-slate-500">{t('Medicine side effects')}</dt>
              <dd className="text-slate-900">{summary.medication_side_effects || t('None reported')}</dd>
            </div>
          </dl>
          {summary.ai_synthesized_brief && (
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <summary className="cursor-pointer text-label text-slate-700">{t('Summary prepared for your doctor')}</summary>
              <p className="mt-2 text-caption font-semibold text-slate-600">{briefLabel}</p>
              <p className="mt-1 whitespace-pre-line text-secondary text-slate-700">{briefBody.join('\n').trim()}</p>
            </details>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-secondary text-slate-600">
            {t('Three short questions for {0}. Your answers and your recent readings are summarised for the doctor before the visit. This is not a diagnosis.', appointment?.doctor_name)}
          </p>
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('1. What is the main reason for this visit?')}</span>
            <textarea required minLength={3} rows={2} value={concern} onChange={(e) => setConcern(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-xl text-body" />
          </label>
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('2. What symptoms have you had, and since when?')}</span>
            <textarea required minLength={3} rows={3} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-xl text-body" />
          </label>
          <label className="block">
            <span className="block text-label text-slate-700 mb-1">{t('3. Any side effects from your medicines? (optional)')}</span>
            <textarea rows={2} value={sideEffects} onChange={(e) => setSideEffects(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-xl text-body" />
          </label>
          {error && <ErrorRetry message={error} />}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700">
              {t('Not now')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-50"
            >
              {saving ? t('Sending…') : t('Send to my doctor')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
