import React, { useEffect, useState } from 'react';
import { UserPlus, CheckCircle2, AlertCircle, MessageSquare, Search, UserCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
import { queueApi, QueueEntry, WaitEstimate, PatientLookup } from '../../api/queue';
import { ClinicDoctor } from '../../api/auth';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, msg } from '../../i18n';
import { relationshipLabel } from '../../utils/labels';

interface WalkInRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Doctors who hold a chamber at the assistant's clinic (from the profile). */
  doctors: ClinicDoctor[];
  clinicId?: string;
  onSuccess: (entry: QueueEntry) => void;
}

type NotificationStatus = 'SUBMITTED' | 'FAILED' | 'NO_CONTACT';

/** Honest SMS wording (PRD AS-7): "submitted" is not "delivered". */
const NOTIFICATION_TEXT: Record<NotificationStatus, { text: string; tone: string }> = {
  SUBMITTED: { text: msg('Token email sent to the patient. Delivery is not confirmed.'), tone: 'text-slate-600' },
  FAILED: { text: msg('The token message could not be sent. Tell the patient their token number in person.'), tone: 'text-rose-700' },
  NO_CONTACT: { text: msg('No email on file, so no message was sent (MediVault does not send SMS). Tell the patient their token number.'), tone: 'text-amber-700' },
};

export const WalkInRegistrationModal: React.FC<WalkInRegistrationModalProps> = ({
  isOpen,
  onClose,
  doctors,
  clinicId,
  onSuccess,
}) => {
  const verifiedDoctors = doctors.filter((d) => d.is_verified);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('MALE');
  const [doctorId, setDoctorId] = useState('');
  // Step 1 (design A03/A03a): look the number up before registering anyone.
  const [lookup, setLookup] = useState<PatientLookup | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [forWhom, setForWhom] = useState(''); // '' = the account holder, else a family member id
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedEntry, setIssuedEntry] = useState<{
    entry: QueueEntry;
    position: number;
    wait: number;
    estimate?: WaitEstimate;
    notification?: NotificationStatus;
  } | null>(null);

  // Pre-select when the clinic has exactly one doctor; otherwise the assistant must choose.
  useEffect(() => {
    if (isOpen && !doctorId && verifiedDoctors.length === 1) {
      setDoctorId(verifiedDoctors[0].doctor_profile_id);
    }
  }, [isOpen, doctorId, verifiedDoctors]);

  const handleLookup = async () => {
    setError(null);
    setLookup(null);
    setForWhom('');
    setIsLookingUp(true);
    try {
      setLookup(await queueApi.lookupPatient(phone.trim(), clinicId));
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not check this number.')));
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup) {
      handleLookup();
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await queueApi.assignToken({
        patient_phone: phone.trim(),
        // Existing patients keep their registered name; only new patients send one.
        ...(lookup.found ? {} : { patient_name: name.trim(), gender, ...(email.trim() ? { patient_email: email.trim() } : {}) }),
        ...(lookup.found && forWhom ? { family_member_id: forWhom } : {}),
        doctor_id: doctorId,
        clinic_id: clinicId,
      });

      setIssuedEntry({
        entry: res.data,
        position: res.position_in_queue,
        wait: res.estimated_wait_minutes,
        estimate: res.wait_estimate,
        notification: res.notification_status,
      });
      onSuccess(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not issue a token. Please try again.')));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setIssuedEntry(null);
    setError(null);
    setPhone('');
    setName('');
    setEmail('');
    setGender('MALE');
    setLookup(null);
    setForWhom('');
    onClose();
  };

  const selectedDoctor = doctors.find((d) => d.doctor_profile_id === issuedEntry?.entry.doctor);

  return (
    <Modal isOpen={isOpen} onClose={handleReset} title={t('Issue Chamber Serial Token')}>
      {issuedEntry ? (
        <div className="text-center py-4 space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <h4 className="text-xl font-bold text-medivault-navy">{t('Serial token issued')}</h4>
            <div className="text-4xl font-extrabold text-teal-700 font-mono my-3">{issuedEntry.entry.token_display}</div>
            <p className="text-sm font-semibold text-slate-800">{issuedEntry.entry.patient_name}</p>
            <p className="text-xs text-slate-500">{issuedEntry.entry.patient_phone}</p>
            <p className="text-xs text-slate-500 mt-1">{issuedEntry.entry.doctor_name || selectedDoctor?.name}</p>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-600 flex justify-around">
            <div>
              <span className="block text-slate-500">{t('Queue position')}</span>
              <strong className="text-sm text-slate-900">{t('#{0} in line', issuedEntry.position)}</strong>
            </div>
            <div>
              <span className="block text-slate-500">{t('Estimated wait')}</span>
              {issuedEntry.estimate && issuedEntry.estimate.minutes === null ? (
                <>
                  <strong className="text-sm text-slate-900">{t('Estimate unavailable')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {t('{0} ahead · no finished visits to estimate from yet', issuedEntry.estimate.patients_ahead)}
                  </span>
                </>
              ) : (
                <>
                  <strong className="text-sm text-slate-900">{t('About {0} min', issuedEntry.estimate?.minutes ?? issuedEntry.wait)}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {issuedEntry.estimate
                      ? t('{0} ahead × ~{1} min, from {2} {3} visit{4}', issuedEntry.estimate.patients_ahead, issuedEntry.estimate.per_patient_minutes, issuedEntry.estimate.samples, issuedEntry.estimate.basis === 'TODAY' ? t('of today\'s') : t('recent'), pl(issuedEntry.estimate.samples))
                      : t('An estimate, not a promise')}
                  </span>
                </>
              )}
            </div>
          </div>

          {issuedEntry.notification && (
            <p className={`text-xs flex items-start justify-center gap-1.5 ${NOTIFICATION_TEXT[issuedEntry.notification].tone}`}>
              <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{t(NOTIFICATION_TEXT[issuedEntry.notification].text)}</span>
            </p>
          )}

          <button
            onClick={handleReset}
            className="w-full py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 transition"
          >
            {t('Done')}
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t('Doctor')}</label>
            {verifiedDoctors.length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                {t('No verified doctor holds a chamber at this clinic yet, so tokens can\'t be issued.')}
              </p>
            ) : (
              <select
                required
                aria-label={t('Doctor')}
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
              >
                <option value="" disabled>
                  {t('Choose a doctor…')}
                </option>
                {verifiedDoctors.map((d) => (
                  <option key={d.doctor_profile_id} value={d.doctor_profile_id}>
                    {d.name}
                    {d.specialty ? ` — ${d.specialty}` : ''}
                    {d.chamber_number ? t(' (Chamber {0})', d.chamber_number) : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t('Patient mobile number (Bangladesh)')}</label>
            <div className="flex gap-2">
              <input
                type="tel"
                required
                inputMode="tel"
                aria-label={t('Patient mobile number (Bangladesh)')}
                placeholder="01XXXXXXXXX"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setLookup(null);
                }}
                className="flex-1 p-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleLookup}
                disabled={isLookingUp || phone.trim().length < 11}
                className="px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" /> {isLookingUp ? t('Checking…') : t('Check number')}
              </button>
            </div>
          </div>

          {lookup?.found && lookup.patient && (
            <div className="p-3 rounded-xl border border-teal-200 bg-teal-50 text-xs text-teal-900 space-y-2">
              <p className="flex items-center gap-1.5 font-bold">
                <UserCheck className="w-4 h-4" /> {t('Existing MediVault patient: {0}', lookup.patient.display_name)}
              </p>
              <p>{t('Confirm the name with the patient before issuing. Their registered details are used.')}</p>
              {lookup.patient.family_members.length > 0 && (
                <label className="block">
                  <span className="block font-semibold mb-1">{t('Who is the visit for?')}</span>
                  <select value={forWhom} onChange={(e) => setForWhom(e.target.value)} className="w-full p-2 border border-teal-300 rounded-lg bg-white">
                    <option value="">{t('{0} (account holder)', lookup.patient.display_name)}</option>
                    {lookup.patient.family_members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.first_name} ({relationshipLabel(m.relationship)})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(lookup.active_tokens_today || []).length > 0 && (
                <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  {t('Already in today\'s queue: {0}.', (lookup.active_tokens_today || []).map((tok) => t('{0} with {1}', tok.token, tok.doctor_name)).join(', '))}
                </p>
              )}
            </div>
          )}

          {lookup && !lookup.found && (
            <>
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2">
                {t('New patient — no MediVault account uses this number. A basic account is created for them.')}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('Patient full name')}</label>
                <input
                  type="text"
                  required
                  aria-label={t('Patient full name')}
                  placeholder={t('As the patient gives it')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Email')} <span className="font-normal text-slate-500">{t('(optional)')}</span>
                </label>
                <input
                  type="email"
                  aria-label={t('Email')}
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {t('Needed for the patient to sign in to MediVault later and to get their token by email. Codes are sent by email only.')}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('Gender')}</label>
                <select
                  aria-label={t('Gender')}
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
                >
                  <option value="MALE">{t('Male')}</option>
                  <option value="FEMALE">{t('Female')}</option>
                  <option value="OTHER">{t('Other')}</option>
                </select>
              </div>
            </>
          )}

          {error && (
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start gap-2 whitespace-pre-line">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end space-x-2 pt-3">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !doctorId || verifiedDoctors.length === 0 || !lookup}
              title={!lookup ? t('Check the number first') : undefined}
              className="px-5 py-2 bg-medivault-primary text-white rounded-lg text-xs font-bold hover:bg-teal-700 disabled:opacity-50 flex items-center space-x-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isSubmitting ? t('Issuing…') : t('Issue Serial Token')}</span>
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
