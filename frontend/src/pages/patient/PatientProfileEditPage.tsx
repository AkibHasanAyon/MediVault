import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { authApi, HealthProfile } from '../../api/auth';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage, apiErrorInfo } from '../../utils/apiError';
import { t } from '../../i18n';

const BLOOD = ['UNKNOWN', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const inputCls = 'w-full px-3 min-h-touch border rounded-xl text-body bg-white';

/** Edit profile (Designs P34a): name and health details. Mobile and email changes need verification. */
export const PatientProfileEditPage: React.FC = () => {
  const { user, updateUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const hp = user?.health_profile;
  const [form, setForm] = useState({
    full_name: user?.full_name || '',
    date_of_birth: hp?.date_of_birth || '',
    gender: hp?.gender || 'MALE',
    blood_group: hp?.blood_group || 'UNKNOWN',
    height_cm: hp?.height_cm != null ? String(hp.height_cm) : '',
    known_allergies: hp?.known_allergies && hp.known_allergies !== 'None reported' ? hp.known_allergies : '',
    emergency_contact_phone: hp?.emergency_contact_phone || '',
  });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const profile = await authApi.updateProfile({
        full_name: form.full_name.trim(),
        date_of_birth: form.date_of_birth || null,
        gender: form.gender as HealthProfile['gender'],
        blood_group: form.blood_group,
        height_cm: form.height_cm ? Number(form.height_cm) : null,
        known_allergies: form.known_allergies.trim(),
        emergency_contact_phone: form.emergency_contact_phone.trim() || null,
      });
      updateUser({ ...user!, ...profile });
      showToast(t('Profile saved.'));
      navigate('/patient/more');
    } catch (err) {
      const e2 = apiErrorInfo(err).body.errors;
      if (e2 && typeof e2 === 'object') setErrors(e2);
      else showToast(getApiErrorMessage(err, t('Your profile could not be saved.')), 'error');
    } finally {
      setSaving(false);
    }
  };

  const err = (k: string) => (errors[k] ? <span className="block text-caption text-rose-700">{errors[k].join(' ')}</span> : null);
  const cls = (k: string) => `${inputCls} ${errors[k] ? 'border-rose-400' : 'border-slate-300'}`;

  return (
    <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <Link to="/patient/more" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('More')}
      </Link>
      <h1 className="text-page-title text-slate-900">{t('Edit profile')}</h1>
      <form onSubmit={save} className="bg-white rounded-card border border-slate-200 p-5 space-y-4" noValidate>
        <label className="block">
          <span className="text-caption text-slate-600">{t('Full name')}</span>
          <input value={form.full_name} onChange={set('full_name')} autoComplete="name" className={cls('full_name')} />
          {err('full_name')}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-caption text-slate-600">{t('Date of birth')}</span>
            <input type="date" value={form.date_of_birth} max={new Date().toISOString().slice(0, 10)} onChange={set('date_of_birth')} className={cls('date_of_birth')} />
            {err('date_of_birth')}
          </label>
          <label className="block">
            <span className="text-caption text-slate-600">{t('Gender')}</span>
            <select value={form.gender} onChange={set('gender')} className={cls('gender')}>
              <option value="MALE">{t('Male')}</option>
              <option value="FEMALE">{t('Female')}</option>
              <option value="OTHER">{t('Other')}</option>
            </select>
          </label>
          <label className="block">
            <span className="text-caption text-slate-600">{t('Blood group')}</span>
            <select value={form.blood_group} onChange={set('blood_group')} className={cls('blood_group')}>
              {BLOOD.map((b) => (
                <option key={b} value={b}>{b === 'UNKNOWN' ? t('Not known') : b}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-caption text-slate-600">{t('Height (cm)')}</span>
            <input type="number" inputMode="decimal" min={30} max={250} step={0.5} value={form.height_cm} onChange={set('height_cm')} className={cls('height_cm')} />
            {err('height_cm')}
          </label>
        </div>
        <label className="block">
          <span className="text-caption text-slate-600">{t('Allergies (medicines, foods)')}</span>
          <textarea value={form.known_allergies} onChange={set('known_allergies')} rows={2} placeholder={t('e.g. Penicillin; none if empty')} className={`${cls('known_allergies')} py-2`} />
          <span className="block text-caption text-slate-500">{t('Doctors you share with see this in the 10-second brief.')}</span>
          {err('known_allergies')}
        </label>
        <label className="block">
          <span className="text-caption text-slate-600">{t('Emergency contact mobile')}</span>
          <input type="tel" inputMode="tel" value={form.emergency_contact_phone} onChange={set('emergency_contact_phone')} placeholder="01XXXXXXXXX" className={cls('emergency_contact_phone')} />
          {err('emergency_contact_phone')}
        </label>
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-secondary text-slate-700">
          {t('Mobile')} <strong>{user?.phone_number}</strong> {t('· Email')} <strong>{user?.email || '—'}</strong>
          <span className="block text-caption text-slate-500">{t('Changing these needs verification; contact MediVault support.')}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Link to="/patient/more" className="px-4 min-h-touch inline-flex items-center rounded-xl border border-slate-300 text-label text-slate-700 hover:bg-slate-50">
            {t('Cancel')}
          </Link>
          <button type="submit" disabled={saving || form.full_name.trim().length < 2} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText">
            {saving ? t('Saving…') : t('Save profile')}
          </button>
        </div>
      </form>
    </main>
  );
};
