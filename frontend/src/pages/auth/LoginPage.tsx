import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Shield,
  Mail,
  ArrowRight,
  UserCheck,
  Stethoscope,
  Users,
  UserPlus,
  LogIn,
  AlertCircle,
  Sparkles,
  Phone,
} from 'lucide-react';
import { authApi, DELETION_DUE_KEY } from '../../api/auth';
import { apiErrorInfo } from '../../utils/apiError';
import { OtpInput } from '../../components/auth/OtpInput';
import { t, dateLocale } from '../../i18n';
import { useToast } from '../../context/ToastContext';

// Bangla digits typed on a Bangla keyboard count as ASCII digits.
const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
const cleanPhone = (s: string) => toAscii(s).replace(/[\s\-()]/g, '');
/** Bangladesh mobile: 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX (same rule as the backend). */
const isBdMobile = (s: string) => /^(?:\+?88)?01[3-9]\d{8}$/.test(cleanPhone(s));

type Identifier = { kind: 'phone' | 'email'; value: string };
const parseIdentifier = (raw: string): Identifier | null => {
  const s = raw.trim();
  if (s.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { kind: 'email', value: s.toLowerCase() } : null;
  return isBdMobile(s) ? { kind: 'phone', value: cleanPhone(s) } : null;
};

type OtpProblem = 'incomplete' | 'mismatch' | 'expired' | 'locked' | 'other';
/** The server's error code decides (its text may be Bangla); older servers only send English text. */
const classifyOtpError = (msg: string, code?: string): OtpProblem => {
  if (code === 'OTP_INVALID') return 'mismatch';
  if (code === 'OTP_EXPIRED') return 'expired';
  if (code === 'OTP_LOCKED') return 'locked';
  const m = msg.toLowerCase();
  if (m.includes('maximum') || m.includes('attempts exceeded')) return 'locked';
  if (m.includes('expired') || m.includes('not requested')) return 'expired';
  if (m.includes('invalid otp') || m.includes('remaining')) return 'mismatch';
  return 'other';
};

export const LoginPage: React.FC = () => {
  const { loginWithOtp, register, isLoading } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  // Set by the Privacy page after the person asked to delete their account (T10.100). Kept in
  // sessionStorage too: clearing the session can redirect here before the navigation state arrives.
  const stateDueAt = (useLocation().state as { deletionDueAt?: string } | null)?.deletionDueAt;
  const deletionDueAt = stateDueAt ?? sessionStorage.getItem(DELETION_DUE_KEY) ?? undefined;

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [step, setStep] = useState<'INPUT' | 'OTP'>('INPUT');

  // Sign-in: mobile number (preferred) or email.
  const [identifier, setIdentifier] = useState('');
  // The identifier the current code was requested for.
  const [target, setTarget] = useState<Identifier | null>(null);
  const [otp, setOtp] = useState('');
  const [otpProblem, setOtpProblem] = useState<OtpProblem | null>(null);

  // Registration
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [role, setRole] = useState<'PATIENT' | 'DOCTOR' | 'ASSISTANT'>('PATIENT');
  const [bmdcNumber, setBmdcNumber] = useState('');
  const [specialty, setSpecialty] = useState('General Medicine');
  const [gender, setGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('MALE');
  const [bloodGroup, setBloodGroup] = useState<string>('UNKNOWN');
  const [dob, setDob] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  // Clinic assistants name their clinic; an administrator then approves the desk (T10.52).
  const [clinics, setClinics] = useState<Array<{ id: string; name: string; branch: string }> | null>(null);
  const [clinicId, setClinicId] = useState('');

  useEffect(() => {
    if (mode !== 'REGISTER' || role !== 'ASSISTANT' || clinics !== null) return;
    authApi
      .publicClinics()
      .then(setClinics)
      .catch(() => setClinics([]));
  }, [mode, role, clinics]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  // Seconds until a new code may be requested (server: resend_countdown_seconds).
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendIn]);

  const startCooldown = (body: Record<string, unknown>) => {
    const nested = body.data as { resend_countdown_seconds?: number } | undefined;
    const secs = Number(nested?.resend_countdown_seconds ?? body.resend_countdown_seconds ?? 60);
    setResendIn(Number.isFinite(secs) && secs > 0 ? secs : 60);
  };

  const goToOtp = (id: Identifier, notice: string) => {
    setTarget(id);
    setSuccessNotice(notice);
    setOtp('');
    setOtpProblem(null);
    setStep('OTP');
  };

  const sentNotice = (id: Identifier) =>
    id.kind === 'email'
      ? t('We sent a 6-digit code to {0}. Check your inbox and spam folder.', id.value)
      : t('We sent a 6-digit code to the email address on the account for {0}. Check your inbox and spam folder.', id.value);

  const handleLoginRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessNotice(null);
    const id = parseIdentifier(identifier);
    if (!id) {
      setErrorMsg(t('Enter your mobile number (e.g. 01712345678) or your email address.'));
      return;
    }

    try {
      const res = await authApi.requestOtp(id.value);
      startCooldown(res);
      goToOtp(id, sentNotice(id));
    } catch (err) {
      const { status, body } = apiErrorInfo(err);
      if (status === 429) {
        // A code was sent moments ago: go straight to entering it.
        startCooldown(body);
        goToOtp(id, t('A code was sent moments ago. Enter it below, or wait to request a new one.'));
      } else if (body.code === 'USER_NOT_FOUND' || status === 404) {
        if (id.kind === 'phone') setPhone(id.value);
        else setRegEmail(id.value);
        setMode('REGISTER');
        setErrorMsg(
          t('No account found with this {0}. Fill in the details below to create one.', id.kind === 'phone' ? t('mobile number') : 'email'),
        );
      } else {
        setErrorMsg(body.message || t('Could not send a code. Check your connection and try again.'));
      }
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessNotice(null);
    if (!isBdMobile(phone)) {
      setErrorMsg(t('Enter a valid Bangladesh mobile number, e.g. 01712345678.'));
      return;
    }
    const email = regEmail.trim().toLowerCase();
    if (!parseIdentifier(email) || !email.includes('@')) {
      setErrorMsg(t('Enter a valid email address. Your sign-in code is sent there.'));
      return;
    }
    if (role === 'ASSISTANT' && !clinicId) {
      setErrorMsg(t('Choose the clinic where you work.'));
      return;
    }
    if (!acceptTerms) {
      setErrorMsg(t('Please read and accept the Terms of use and Privacy notice.'));
      return;
    }

    try {
      await register({
        full_name: fullName.trim(),
        phone_number: cleanPhone(phone),
        email,
        role,
        accept_terms: true,
        bmdc_number: role === 'DOCTOR' ? bmdcNumber.trim() : undefined,
        clinic_id: role === 'ASSISTANT' ? clinicId : undefined,
        specialty: role === 'DOCTOR' ? specialty.trim() : undefined,
        gender: role === 'PATIENT' ? gender : undefined,
        blood_group: role === 'PATIENT' ? bloodGroup : undefined,
        date_of_birth: role === 'PATIENT' && dob ? dob : undefined,
      });
      setResendIn(60);
      const id: Identifier = { kind: 'email', value: email };
      goToOtp(id, t('Account created. {0}', sentNotice(id)));
    } catch (err) {
      const { body } = apiErrorInfo(err);
      const errors = body.errors || {};
      const first = (k: string) => (Array.isArray(errors[k]) ? errors[k][0] : undefined);
      setErrorMsg(
        first('phone_number') ||
          first('email') ||
          first('accept_terms') ||
          first('bmdc_number') ||
          first('clinic_id') ||
          body.message ||
          t('Registration failed. Please check your details.'),
      );
    }
  };

  const verify = async (code: string) => {
    if (!target || isLoading) return;
    setErrorMsg(null);
    if (code.length !== 6) {
      setSuccessNotice(null);
      setOtpProblem('incomplete');
      setErrorMsg(t('Enter all 6 digits of the code.'));
      return;
    }

    try {
      const reply = await loginWithOtp(target.value, code);
      sessionStorage.removeItem(DELETION_DUE_KEY);
      if (reply?.deletion_cancelled) showToast(t('Welcome back. Your account deletion was cancelled.'));
      const stored = localStorage.getItem('user');
      const userObj = stored ? JSON.parse(stored) : null;
      const targetRole = userObj?.role || role;

      if (targetRole === 'DOCTOR') navigate('/doctor');
      else if (targetRole === 'ASSISTANT') navigate('/assistant');
      else navigate('/patient');
    } catch (err) {
      setSuccessNotice(null);
      const { body } = apiErrorInfo(err);
      const msg: string = body.message || '';
      const problem = classifyOtpError(msg, body.code);
      setOtpProblem(problem);
      if (problem === 'mismatch') {
        const left = typeof body.attempts_remaining === 'number' ? t('{0} attempt(s) remaining.', body.attempts_remaining) : '';
        setErrorMsg(t('That code does not match. {0}', left).trim());
        setOtp('');
      } else if (problem === 'expired') {
        setErrorMsg(t('This code has expired. Request a new code below.'));
      } else if (problem === 'locked') {
        setErrorMsg(t('Too many wrong attempts. Request a new code below.'));
      } else {
        setErrorMsg(msg || t('Could not verify the code. Check your connection and try again.'));
      }
    }
  };

  const handleOtpVerify = (e: React.FormEvent) => {
    e.preventDefault();
    verify(otp.trim());
  };

  const handleResendOtp = async () => {
    if (!target) return;
    setErrorMsg(null);
    setIsResending(true);
    try {
      const res = await authApi.requestOtp(target.value);
      startCooldown(res);
      setOtp('');
      setOtpProblem(null);
      setSuccessNotice(t('A new code was sent. {0}', target.kind === 'email' ? t('Check your inbox.') : '').trim());
    } catch (err) {
      setSuccessNotice(null);
      const { status, body } = apiErrorInfo(err);
      if (status === 429) startCooldown(body);
      setErrorMsg(body.message || t('Could not send a new code.'));
    } finally {
      setIsResending(false);
    }
  };

  const needsNewCode = otpProblem === 'expired' || otpProblem === 'locked';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-medivault-navy to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl p-6 sm:p-8 border border-slate-100">

        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-medivault-primary to-medivault-accent flex items-center justify-center text-white shadow-lg mb-3">
            <Shield className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-medivault-navy">{t('MediVault Bangladesh')}</h2>
          <p className="text-caption text-slate-500 mt-1">
            {t('Personal health records, prescriptions and clinic queues in one place')}
          </p>
        </div>

        {/* Sign in / Create account */}
        {step === 'INPUT' && (
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-2xl mb-6">
            <button
              type="button"
              onClick={() => { setMode('LOGIN'); setErrorMsg(null); setSuccessNotice(null); }}
              className={`min-h-touch rounded-xl text-label transition flex items-center justify-center space-x-1.5 ${
                mode === 'LOGIN' ? 'bg-white text-medivault-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <LogIn className="w-4 h-4" />
              <span>{t('Sign In (লগইন)')}</span>
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER'); setErrorMsg(null); setSuccessNotice(null); }}
              className={`min-h-touch rounded-xl text-label transition flex items-center justify-center space-x-1.5 ${
                mode === 'REGISTER' ? 'bg-white text-medivault-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              <span>{t('Create Account (নিবন্ধন)')}</span>
            </button>
          </div>
        )}

        {deletionDueAt && step === 'INPUT' && (
          <div role="status" className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-900 text-secondary rounded-xl space-y-1">
            <p className="font-semibold">
              {t('Your account is locked and will be deleted on {0}.',
                new Date(deletionDueAt).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' }))}
            </p>
            <p>{t('Changed your mind? Sign in with a code before then and nothing is deleted.')}</p>
          </div>
        )}
        {errorMsg && (
          <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-secondary rounded-xl flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successNotice && (
          <div role="status" className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-secondary rounded-xl flex items-center space-x-2">
            <Sparkles className="w-4 h-4 flex-shrink-0 text-emerald-600" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* --- Sign in: mobile number first, email also accepted --- */}
        {step === 'INPUT' && mode === 'LOGIN' && (
          <form onSubmit={handleLoginRequest} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-id" className="block text-label text-slate-700 mb-2">
                {t('Mobile number or email (মোবাইল নম্বর বা ইমেইল)')}
              </label>
              <div className="relative">
                {identifier.includes('@') ? (
                  <Mail className="w-5 h-5 text-slate-400 absolute left-3.5 top-3" />
                ) : (
                  <Phone className="w-5 h-5 text-slate-400 absolute left-3.5 top-3" />
                )}
                <input
                  id="login-id"
                  type="text"
                  inputMode={identifier.includes('@') || /[a-z]/i.test(identifier) ? 'email' : 'tel'}
                  autoComplete="username"
                  placeholder="01712345678"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full pl-11 pr-4 py-3 border border-slate-300 rounded-xl text-body font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <p className="text-caption text-slate-500 mt-1.5">{t('We email you a 6-digit code. No password needed.')}</p>
            </div>

            <button
              type="submit"
              disabled={isLoading || !identifier.trim()}
              className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
            >
              <span>{isLoading ? t('Sending code…') : t('Send code')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* --- Create account --- */}
        {step === 'INPUT' && mode === 'REGISTER' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reg-name" className="block text-label text-slate-700 mb-1.5">
                {t('Full Name (পুরো নাম)')} <span className="text-rose-500">*</span>
              </label>
              <input
                id="reg-name"
                type="text"
                required
                autoComplete="name"
                placeholder={t('e.g. Rahim Ahmed')}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-body font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-label text-slate-700 mb-1.5">
                {t('Mobile number (মোবাইল নম্বর)')} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="01712345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  aria-invalid={phone.trim() !== '' && !isBdMobile(phone) ? true : undefined}
                  className="w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-xl text-body font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              {phone.trim() !== '' && !isBdMobile(phone) && (
                <p className="text-caption text-rose-700 mt-1">{t('Use an 11-digit Bangladesh mobile number starting with 01.')}</p>
              )}
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-label text-slate-700 mb-1.5">
                {t('Email (ইমেইল)')} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-xl text-body font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <p className="text-caption text-slate-500 mt-1">{t('Your 6-digit sign-in code is sent here. You can still sign in with your mobile number.')}</p>
            </div>

            <div>
              <span className="block text-label text-slate-700 mb-1.5">{t('Account type (অ্যাকাউন্টের ধরণ)')}</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'PATIENT' as const, label: t('Patient (রোগী)'), icon: UserCheck },
                  { id: 'DOCTOR' as const, label: t('Doctor (ডাক্তার)'), icon: Stethoscope },
                  { id: 'ASSISTANT' as const, label: t('Assistant'), icon: Users },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={role === item.id}
                    onClick={() => setRole(item.id)}
                    className={`min-h-touch py-2 px-1 text-center rounded-xl border text-label transition flex flex-col items-center justify-center space-y-1 ${
                      role === item.id
                        ? 'border-medivault-primary bg-teal-50 text-medivault-primary shadow-sm'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <item.icon className="w-4 h-4" />
                    <span className="text-caption">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {role === 'DOCTOR' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-teal-50/60 rounded-xl border border-teal-100">
                <div>
                  <label htmlFor="reg-bmdc" className="block text-caption font-bold text-teal-900 mb-1">
                    {t('BMDC Reg. Number')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="reg-bmdc"
                    type="text"
                    required
                    placeholder="e.g. A-45892"
                    value={bmdcNumber}
                    onChange={(e) => setBmdcNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-teal-200 rounded-lg text-secondary font-mono font-bold focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label htmlFor="reg-specialty" className="block text-caption font-bold text-teal-900 mb-1">
                    {t('Primary Specialty')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="reg-specialty"
                    type="text"
                    required
                    placeholder={t('e.g. Internal Medicine')}
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-teal-200 rounded-lg text-secondary font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <p className="sm:col-span-2 text-caption text-teal-900">
                  {t('A MediVault administrator checks your BM&DC registration before you can see patient records or prescribe.')}
                </p>
              </div>
            )}

            {role === 'ASSISTANT' && (
              <div className="p-3 bg-teal-50/60 rounded-xl border border-teal-100 space-y-1">
                <label htmlFor="reg-clinic" className="block text-caption font-bold text-teal-900">
                  {t('Clinic where you work')} <span className="text-rose-500">*</span>
                </label>
                <select
                  id="reg-clinic"
                  value={clinicId}
                  onChange={(e) => setClinicId(e.target.value)}
                  className="w-full px-3 min-h-touch bg-white border border-teal-200 rounded-lg text-secondary focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="">{clinics === null ? t('Loading clinics…') : t('Choose a clinic')}</option>
                  {(clinics || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.branch ? `, ${c.branch}` : ''}
                    </option>
                  ))}
                </select>
                {clinics !== null && clinics.length === 0 && (
                  <p className="text-caption text-rose-700">{t('No clinics are listed yet. Ask your clinic to contact MediVault.')}</p>
                )}
                <p className="text-caption text-teal-900">{t('A MediVault administrator approves your desk after your clinic confirms you.')}</p>
              </div>
            )}

            {role === 'PATIENT' && (
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <label htmlFor="reg-gender" className="block text-caption font-bold text-slate-700 mb-1">{t('Gender (লিঙ্গ)')}</label>
                  <select
                    id="reg-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as typeof gender)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-secondary font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  >
                    <option value="MALE">{t('Male (পুরুষ)')}</option>
                    <option value="FEMALE">{t('Female (নারী)')}</option>
                    <option value="OTHER">{t('Other (অন্যান্য)')}</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-blood" className="block text-caption font-bold text-slate-700 mb-1">{t('Blood Group (রক্তের গ্রুপ)')}</label>
                  <select
                    id="reg-blood"
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-secondary font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  >
                    <option value="UNKNOWN">{t('Select / Unknown')}</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2">
                  <label htmlFor="reg-dob" className="block text-caption font-bold text-slate-700 mb-1">
                    {t('Date of Birth (জন্ম তারিখ) — optional')}
                  </label>
                  <input
                    id="reg-dob"
                    type="date"
                    value={dob}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setDob(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-secondary font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5 w-5 h-5 accent-teal-700 shrink-0"
              />
              <span className="text-secondary text-slate-700">
                {t('I have read and accept the')}{' '}
                <a href="/terms" target="_blank" rel="noreferrer" className="font-semibold text-medivault-primaryDark underline">
                  {t('Terms of use and Privacy notice')}
                </a>
                {t(', including how my health information is stored, shared with doctors I choose, and processed by AI.')}{' '}
                <span className="text-rose-500">*</span>
              </span>
            </label>

            <button
              type="submit"
              disabled={isLoading || !fullName.trim() || !phone.trim() || !regEmail.trim() || !acceptTerms || (role === 'ASSISTANT' && !clinicId)}
              className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
            >
              <span>{isLoading ? t('Creating account…') : t('Create account & send code')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* --- Code entry --- */}
        {step === 'OTP' && target && (
          <form onSubmit={handleOtpVerify} className="space-y-4" noValidate>
            <div className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-secondary text-slate-600">
              <span className="min-w-0 truncate">
                {target.kind === 'phone' ? t('Mobile') : t('Email')}: <strong className="text-slate-800">{target.value}</strong>
              </span>
              <button
                type="button"
                onClick={() => { setStep('INPUT'); setErrorMsg(null); setSuccessNotice(null); setOtpProblem(null); }}
                className="shrink-0 text-label text-medivault-primaryDark hover:underline"
              >
                {t('Change')}
              </button>
            </div>

            <div>
              <p className="text-label text-slate-700 text-center mb-3">{t('Enter the 6-digit code (যাচাইকরণ কোড)')}</p>
              <OtpInput
                value={otp}
                onChange={(v) => {
                  setOtp(v);
                  if (otpProblem === 'incomplete' || otpProblem === 'mismatch') setOtpProblem(null);
                }}
                onComplete={(code) => !needsNewCode && verify(code)}
                disabled={isLoading || needsNewCode}
                invalid={otpProblem === 'mismatch' || otpProblem === 'incomplete'}
                autoFocus
              />
              <p className="text-caption text-slate-500 mt-2 text-center">{t('The code is valid for 5 minutes. You can paste it.')}</p>
            </div>

            {!needsNewCode && (
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
              >
                <span>{isLoading ? t('Verifying…') : t('Verify & continue')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={isResending || resendIn > 0}
                onClick={handleResendOtp}
                className={
                  needsNewCode
                    ? 'w-full min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-60'
                    : 'min-h-touch text-label text-medivault-primaryDark hover:underline disabled:opacity-60 disabled:no-underline'
                }
              >
                {isResending
                  ? t('Sending a new code…')
                  : resendIn > 0
                  ? t('Request a new code in {0}:{1}', Math.floor(resendIn / 60), String(resendIn % 60).padStart(2, '0'))
                  : needsNewCode
                  ? t('Send a new code')
                  : t('Didn\'t get a code? Send a new one')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
