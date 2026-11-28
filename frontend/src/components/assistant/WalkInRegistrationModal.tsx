import React, { useEffect, useState } from 'react';
import { UserPlus, CheckCircle2, AlertCircle, MessageSquare } from 'lucide-react';
import { Modal } from '../common/Modal';
import { queueApi, QueueEntry } from '../../api/queue';
import { ClinicDoctor } from '../../api/auth';
import { getApiErrorMessage } from '../../utils/apiError';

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
  SUBMITTED: { text: 'Token message submitted to the patient. Delivery is not confirmed.', tone: 'text-slate-600' },
  FAILED: { text: 'The token message could not be sent. Tell the patient their token number in person.', tone: 'text-rose-700' },
  NO_CONTACT: { text: 'No phone or email on file, so no message was sent. Tell the patient their token number.', tone: 'text-amber-700' },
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
  const [gender, setGender] = useState('MALE');
  const [doctorId, setDoctorId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedEntry, setIssuedEntry] = useState<{
    entry: QueueEntry;
    position: number;
    wait: number;
    notification?: NotificationStatus;
  } | null>(null);

  // Pre-select when the clinic has exactly one doctor; otherwise the assistant must choose.
  useEffect(() => {
    if (isOpen && !doctorId && verifiedDoctors.length === 1) {
      setDoctorId(verifiedDoctors[0].doctor_profile_id);
    }
  }, [isOpen, doctorId, verifiedDoctors]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await queueApi.assignToken({
        patient_phone: phone.trim(),
        patient_name: name.trim(),
        gender,
        doctor_id: doctorId,
        clinic_id: clinicId,
      });

      setIssuedEntry({
        entry: res.data,
        position: res.position_in_queue,
        wait: res.estimated_wait_minutes,
        notification: res.notification_status,
      });
      onSuccess(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not issue a token. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setIssuedEntry(null);
    setError(null);
    setPhone('');
    setName('');
    setGender('MALE');
    onClose();
  };

  const selectedDoctor = doctors.find((d) => d.doctor_profile_id === issuedEntry?.entry.doctor);

  return (
    <Modal isOpen={isOpen} onClose={handleReset} title="Issue Chamber Serial Token">
      {issuedEntry ? (
        <div className="text-center py-4 space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <h4 className="text-xl font-bold text-medivault-navy">Serial token issued</h4>
            <div className="text-4xl font-extrabold text-teal-700 font-mono my-3">{issuedEntry.entry.token_display}</div>
            <p className="text-sm font-semibold text-slate-800">{issuedEntry.entry.patient_name}</p>
            <p className="text-xs text-slate-500">{issuedEntry.entry.patient_phone}</p>
            <p className="text-xs text-slate-500 mt-1">{issuedEntry.entry.doctor_name || selectedDoctor?.name}</p>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-600 flex justify-around">
            <div>
              <span className="block text-slate-500">Queue position</span>
              <strong className="text-sm text-slate-900">#{issuedEntry.position} in line</strong>
            </div>
            <div>
              <span className="block text-slate-500">Estimated wait</span>
              <strong className="text-sm text-slate-900">About {issuedEntry.wait} min</strong>
              <span className="block text-[11px] text-slate-400">An estimate, not a promise</span>
            </div>
          </div>

          {issuedEntry.notification && (
            <p className={`text-xs flex items-start justify-center gap-1.5 ${NOTIFICATION_TEXT[issuedEntry.notification].tone}`}>
              <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{NOTIFICATION_TEXT[issuedEntry.notification].text}</span>
            </p>
          )}

          <button
            onClick={handleReset}
            className="w-full py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 transition"
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Doctor</label>
            {verifiedDoctors.length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                No verified doctor holds a chamber at this clinic yet, so tokens can't be issued.
              </p>
            ) : (
              <select
                required
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
              >
                <option value="" disabled>
                  Choose a doctor…
                </option>
                {verifiedDoctors.map((d) => (
                  <option key={d.doctor_profile_id} value={d.doctor_profile_id}>
                    {d.name}
                    {d.specialty ? ` — ${d.specialty}` : ''}
                    {d.chamber_number ? ` (Chamber ${d.chamber_number})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Patient mobile number (Bangladesh)</label>
            <input
              type="tel"
              required
              inputMode="tel"
              placeholder="01XXXXXXXXX"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              If this number already has a MediVault account, the token is added to that patient.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Patient full name</label>
            <input
              type="text"
              required
              placeholder="As the patient gives it"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
            >
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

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
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !doctorId || verifiedDoctors.length === 0}
              className="px-5 py-2 bg-medivault-primary text-white rounded-lg text-xs font-bold hover:bg-teal-700 disabled:opacity-50 flex items-center space-x-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isSubmitting ? 'Issuing…' : 'Issue Serial Token'}</span>
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
