import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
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
import { authApi } from '../../api/auth';
import { OtpInput } from '../../components/auth/OtpInput';

// Bangla digits typed on a Bangla keyboard count as ASCII digits.
const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
const cleanPhone = (s: string) => toAscii(s).replace(/[\s\-()]/g, '');
/** Bangladesh mobile: 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX (same rule as the backend). */
const isBdMobile = (s: string) => /^(?:\+?88)?01[3-9]\d{8}$/.test(cleanPhone(s));

type Identifier = { kind: 'phone' | 'email'; value: string };
const parseIdentifier = (raw: string): Identifier | null => {
  const t = raw.trim();
  if (t.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? { kind: 'email', value: t.toLowerCase() } : null;
  return isBdMobile(t) ? { kind: 'phone', value: cleanPhone(t) } : null;
};

type OtpProblem = 'incomplete' | 'mismatch' | 'expired' | 'locked' | 'other';
const classifyOtpError = (msg: string): OtpProblem => {
  const m = msg.toLowerCase();
  if (m.includes('maximum') || m.includes('attempts exceeded')) return 'locked';
  if (m.includes('expired') || m.includes('not requested')) return 'expired';
  if (m.includes('invalid otp') || m.includes('remaining')) return 'mismatch';
  return 'other';
};

export const LoginPage: React.FC = () => {
  const { loginWithOtp, register, isLoading } = useAuth();
  const navigate = useNavigate();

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

  const startCooldown = (body: any) => {
    const secs = Number(body?.data?.resend_countdown_seconds ?? body?.resend_countdown_seconds ?? 60);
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
      ? `We sent a 6-digit code to ${id.value}. Check your inbox and spam folder.`
      : `We sent a 6-digit code to the email address on the account for ${id.value}. Check your inbox and spam folder.`;

  const handleLoginRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessNotice(null);
    const id = parseIdentifier(identifier);
    if (!id) {
      setErrorMsg('Enter your mobile number (e.g. 01712345678) or your email address.');
      return;
    }

    try {
      const res = await authApi.requestOtp(id.value);
      startCooldown(res);
      goToOtp(id, sentNotice(id));
    } catch (err: any) {
      if (err?.response?.status === 429) {
        // A code was sent moments ago: go straight to entering it.
        startCooldown(err.response.data);
        goToOtp(id, 'A code was sent moments ago. Enter it below, or wait to request a new one.');
      } else if (err?.response?.data?.code === 'USER_NOT_FOUND' || err?.response?.status === 404) {
        if (id.kind === 'phone') setPhone(id.value);
        else setRegEmail(id.value);
        setMode('REGISTER');
        setErrorMsg(
          `No account found with this ${id.kind === 'phone' ? 'mobile number' : 'email'}. Fill in the details below to create one.`,
        );
      } else {
        setErrorMsg(err?.response?.data?.message || 'Could not send a code. Check your connection and try again.');
      }
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessNotice(null);
    if (!isBdMobile(phone)) {
      setErrorMsg('Enter a valid Bangladesh mobile number, e.g. 01712345678.');
      return;
    }
    const email = regEmail.trim().toLowerCase();
    if (!parseIdentifier(email) || !email.includes('@')) {
      setErrorMsg('Enter a valid email address. Your sign-in code is sent there.');
      return;
    }
    if (role === 'ASSISTANT' && !clinicId) {
      setErrorMsg('Choose the clinic where you work.');
      return;
    }
    if (!acceptTerms) {
      setErrorMsg('Please read and accept the Terms of use and Privacy notice.');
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
      goToOtp(id, `Account created. ${sentNotice(id)}`);
    } catch (err: any) {
      const errors = err?.response?.data?.errors || {};
      const first = (k: string) => (Array.isArray(errors[k]) ? errors[k][0] : undefined);
      setErrorMsg(
        first('phone_number') ||
          first('email') ||
          first('accept_terms') ||
          first('bmdc_number') ||
          first('clinic_id') ||
          err?.response?.data?.message ||
          'Registration failed. Please check your details.',
      );
    }
  };

  const verify = async (code: string) => {
    if (!target || isLoading) return;
    setErrorMsg(null);
    if (code.length !== 6) {
      setSuccessNotice(null);
      setOtpProblem('incomplete');
      setErrorMsg('Enter all 6 digits of the code.');
      return;
    }

    try {
      await loginWithOtp(target.value, code);
      const stored = localStorage.getItem('user');
      const userObj = stored ? JSON.parse(stored) : null;
      const targetRole = userObj?.role || role;

      if (targetRole === 'DOCTOR') navigate('/doctor');
      else if (targetRole === 'ASSISTANT') navigate('/assistant');
      else navigate('/patient');
    } catch (err: any) {
      setSuccessNotice(null);
      const msg: string = err?.response?.data?.message || '';
      const problem = classifyOtpError(msg);
      setOtpProblem(problem);
      if (problem === 'mismatch') {
        setErrorMsg(`That code does not match. ${msg.replace(/^Invalid OTP code\.\s*/i, '')}`.trim());
        setOtp('');
      } else if (problem === 'expired') {
        setErrorMsg('This code has expired. Request a new code below.');
      } else if (problem === 'locked') {
        setErrorMsg('Too many wrong attempts. Request a new code below.');
      } else {
        setErrorMsg(msg || 'Could not verify the code. Check your connection and try again.');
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
      setSuccessNotice(`A new code was sent. ${target.kind === 'email' ? 'Check your inbox.' : ''}`.trim());
    } catch (err: any) {
      setSuccessNotice(null);
      if (err?.response?.status === 429) startCooldown(err.response.data);
      setErrorMsg(err?.response?.data?.message || 'Could not send a new code.');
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
          <h2 className="text-2xl font-black text-medivault-navy">MediVault Bangladesh</h2>
          <p className="text-caption text-slate-500 mt-1">
            Personal health records, prescriptions and clinic queues in one place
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
              <span>Sign In (লগইন)</span>
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER'); setErrorMsg(null); setSuccessNotice(null); }}
              className={`min-h-touch rounded-xl text-label transition flex items-center justify-center space-x-1.5 ${
                mode === 'REGISTER' ? 'bg-white text-medivault-navy shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              <span>Create Account (নিবন্ধন)</span>
            </button>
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
                Mobile number or email (মোবাইল নম্বর বা ইমেইল)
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
              <p className="text-caption text-slate-500 mt-1.5">We email you a 6-digit code. No password needed.</p>
            </div>

            <button
              type="submit"
              disabled={isLoading || !identifier.trim()}
              className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
            >
              <span>{isLoading ? 'Sending code…' : 'Send code'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* --- Create account --- */}
        {step === 'INPUT' && mode === 'REGISTER' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reg-name" className="block text-label text-slate-700 mb-1.5">
                Full Name (পুরো নাম) <span className="text-rose-500">*</span>
              </label>
              <input
                id="reg-name"
                type="text"
                required
                autoComplete="name"
                placeholder="e.g. Rahim Ahmed"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-body font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-label text-slate-700 mb-1.5">
                Mobile number (মোবাইল নম্বর) <span className="text-rose-500">*</span>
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
                <p className="text-caption text-rose-700 mt-1">Use an 11-digit Bangladesh mobile number starting with 01.</p>
              )}
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-label text-slate-700 mb-1.5">
                Email (ইমেইল) <span className="text-rose-500">*</span>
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
              <p className="text-caption text-slate-500 mt-1">Your 6-digit sign-in code is sent here. You can still sign in with your mobile number.</p>
            </div>

            <div>
              <span className="block text-label text-slate-700 mb-1.5">Account type (অ্যাকাউন্টের ধরণ)</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'PATIENT', label: 'Patient (রোগী)', icon: UserCheck },
                  { id: 'DOCTOR', label: 'Doctor (ডাক্তার)', icon: Stethoscope },
                  { id: 'ASSISTANT', label: 'Assistant', icon: Users },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={role === item.id}
                    onClick={() => setRole(item.id as any)}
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
                    BMDC Reg. Number <span className="text-rose-500">*</span>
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
                    Primary Specialty <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="reg-specialty"
                    type="text"
                    required
                    placeholder="e.g. Internal Medicine"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-teal-200 rounded-lg text-secondary font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <p className="sm:col-span-2 text-caption text-teal-900">
                  A MediVault administrator checks your BM&amp;DC registration before you can see patient records or prescribe.
                </p>
              </div>
            )}

            {role === 'ASSISTANT' && (
              <div className="p-3 bg-teal-50/60 rounded-xl border border-teal-100 space-y-1">
                <label htmlFor="reg-clinic" className="block text-caption font-bold text-teal-900">
                  Clinic where you work <span className="text-rose-500">*</span>
                </label>
                <select
                  id="reg-clinic"
                  value={clinicId}
                  onChange={(e) => setClinicId(e.target.value)}
                  className="w-full px-3 min-h-touch bg-white border border-teal-200 rounded-lg text-secondary focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="">{clinics === null ? 'Loading clinics…' : 'Choose a clinic'}</option>
                  {(clinics || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.branch ? `, ${c.branch}` : ''}
                    </option>
                  ))}
                </select>
                {clinics !== null && clinics.length === 0 && (
                  <p className="text-caption text-rose-700">No clinics are listed yet. Ask your clinic to contact MediVault.</p>
                )}
                <p className="text-caption text-teal-900">A MediVault administrator approves your desk after your clinic confirms you.</p>
              </div>
            )}

            {role === 'PATIENT' && (
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <label htmlFor="reg-gender" className="block text-caption font-bold text-slate-700 mb-1">Gender (লিঙ্গ)</label>
                  <select
                    id="reg-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as any)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-secondary font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  >
                    <option value="MALE">Male (পুরুষ)</option>
                    <option value="FEMALE">Female (নারী)</option>
                    <option value="OTHER">Other (অন্যান্য)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-blood" className="block text-caption font-bold text-slate-700 mb-1">Blood Group (রক্তের গ্রুপ)</label>
                  <select
                    id="reg-blood"
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-secondary font-medium focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  >
                    <option value="UNKNOWN">Select / Unknown</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2">
                  <label htmlFor="reg-dob" className="block text-caption font-bold text-slate-700 mb-1">
                    Date of Birth (জন্ম তারিখ) — optional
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
                I have read and accept the{' '}
                <a href="/terms" target="_blank" rel="noreferrer" className="font-semibold text-medivault-primaryDark underline">
                  Terms of use and Privacy notice
                </a>
                , including how my health information is stored, shared with doctors I choose, and processed by AI.{' '}
                <span className="text-rose-500">*</span>
              </span>
            </label>

            <button
              type="submit"
              disabled={isLoading || !fullName.trim() || !phone.trim() || !regEmail.trim() || !acceptTerms || (role === 'ASSISTANT' && !clinicId)}
              className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
            >
              <span>{isLoading ? 'Creating account…' : 'Create account & send code'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* --- Code entry --- */}
        {step === 'OTP' && target && (
          <form onSubmit={handleOtpVerify} className="space-y-4" noValidate>
            <div className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-secondary text-slate-600">
              <span className="min-w-0 truncate">
                {target.kind === 'phone' ? 'Mobile' : 'Email'}: <strong className="text-slate-800">{target.value}</strong>
              </span>
              <button
                type="button"
                onClick={() => { setStep('INPUT'); setErrorMsg(null); setSuccessNotice(null); setOtpProblem(null); }}
                className="shrink-0 text-label text-medivault-primaryDark hover:underline"
              >
                Change
              </button>
            </div>

            <div>
              <p className="text-label text-slate-700 text-center mb-3">Enter the 6-digit code (যাচাইকরণ কোড)</p>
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
              <p className="text-caption text-slate-500 mt-2 text-center">The code is valid for 5 minutes. You can paste it.</p>
            </div>

            {!needsNewCode && (
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark transition flex items-center justify-center space-x-2 shadow-sm disabled:opacity-50"
              >
                <span>{isLoading ? 'Verifying…' : 'Verify & continue'}</span>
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
                  ? 'Sending a new code…'
                  : resendIn > 0
                  ? `Request a new code in ${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}`
                  : needsNewCode
                  ? 'Send a new code'
                  : "Didn't get a code? Send a new one"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
