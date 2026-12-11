import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Keyboard, Loader2, ShieldCheck, AlertCircle, UserRound } from 'lucide-react';
import { Modal } from '../common/Modal';
import { sharingApi, DoctorScanResult, ScanFailureCode } from '../../api/sharing';
import { getApiErrorMessage, apiErrorInfo } from '../../utils/apiError';
import { t, msg, dateLocale } from '../../i18n';
import { genderLabel, relationshipTitle } from '../../utils/labels';

/** Shown when the server gives a code but no message (PRD QR-4: each failure is distinct). */
/** The browser's built-in QR reader where it exists (not Chrome/Edge on Windows); jsQR otherwise. */
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
};

const SCAN_FAILURE_FALLBACK: Record<ScanFailureCode, string> = {
  TOKEN_INVALID: msg('This QR code is not a valid MediVault consultation pass.'),
  TOKEN_EXPIRED: msg('This consultation pass has expired. Ask the patient to generate a new one.'),
  TOKEN_REVOKED: msg('The patient has revoked this consultation pass.'),
  DOCTOR_NOT_AUTHORIZED: msg('Only verified doctors can open consultation passes. Your BM&DC verification may be pending.'),
  SHARE_BOUND_TO_OTHER_DOCTOR: msg('This pass is already in use by another doctor. Ask the patient for a new one.'),
};

type Phase = 'capture' | 'validating' | 'confirm';
type Cam = 'idle' | 'starting' | 'live' | 'denied' | 'nocamera' | 'unsupported' | 'error';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (result: DoctorScanResult) => void;
}

/** "medivault://consultation?token=…&share_id=…" or a bare token -> token. */
const tokenFrom = (raw: string) => {
  const s = raw.trim();
  return s.includes('token=') ? s.split('token=')[1].split('&')[0] : s;
};

/**
 * Scan a patient's consultation pass (Designs D04–D04b): webcam (BarcodeDetector where the browser
 * has it, otherwise jsQR) or a pasted code → validating → confirm identity and scope → open.
 */
export const QrScannerModal: React.FC<QrScannerModalProps> = ({ isOpen, onClose, onScanSuccess }) => {
  const [phase, setPhase] = useState<Phase>('capture');
  const [method, setMethod] = useState<'camera' | 'paste'>('camera');
  const [cam, setCam] = useState<Cam>('idle');
  const [tokenInput, setTokenInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<DoctorScanResult | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const busyRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const validate = useCallback(async (raw: string) => {
    const token = tokenFrom(raw);
    if (!token || busyRef.current) return;
    busyRef.current = true;
    stopCamera();
    setErrorMsg('');
    setPhase('validating');
    try {
      setResult(await sharingApi.scanQR(token));
      setPhase('confirm');
    } catch (err) {
      const { body } = apiErrorInfo(err);
      const code = body.code as ScanFailureCode | undefined;
      setErrorMsg(body.error || (code && SCAN_FAILURE_FALLBACK[code] && t(SCAN_FAILURE_FALLBACK[code])) || getApiErrorMessage(err, t('Could not verify this consultation pass.')));
      setPhase('capture');
      setCam('idle');
    } finally {
      busyRef.current = false;
    }
  }, [stopCamera]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCam('unsupported');
      return;
    }
    setCam('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setCam('live');
      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
      timerRef.current = window.setInterval(async () => {
        if (busyRef.current || !video.videoWidth) return;
        try {
          let text: string | null = null;
          if (detector) {
            const codes = await detector.detect(video);
            text = codes?.[0]?.rawValue || null;
          } else {
            const canvas = canvasRef.current!;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(video, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            text = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
          }
          if (text) validate(text);
        } catch {
          /* a frame that cannot be read is skipped */
        }
      }, 250);
    } catch (err) {
      stopCamera();
      const name = (err as { name?: string } | null)?.name;
      setCam(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nocamera' : 'error');
    }
  }, [stopCamera, validate]);

  // Open → camera by default; close → always release the camera.
  useEffect(() => {
    if (isOpen) {
      setPhase('capture');
      setResult(null);
      setErrorMsg('');
      setTokenInput('');
      setCam('idle');
    } else {
      stopCamera();
    }
  }, [isOpen, stopCamera]);

  useEffect(() => {
    if (isOpen && phase === 'capture' && method === 'camera' && cam === 'idle') startCamera();
    if (method === 'paste') stopCamera();
  }, [isOpen, phase, method, cam, startCamera, stopCamera]);

  useEffect(() => stopCamera, [stopCamera]);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const p = result?.patient;
  const scope = result?.permitted_scope;
  const shared = result
    ? [
        scope?.all_documents ? t('All records') : (result.permitted_documents?.length ?? 0) > 0 ? t('{0} selected record(s)', result.permitted_documents.length) : t('No records'),
        scope?.vitals_90d ? t('90-day readings') : null,
        scope?.active_medications ? t('Medicine list') : null,
      ].filter(Boolean)
    : [];

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={phase === 'confirm' ? t('Confirm the patient') : t('Scan consultation pass')}>
      {phase === 'validating' && (
        <div className="py-10 flex flex-col items-center gap-3 text-center" role="status">
          <Loader2 className="w-8 h-8 text-medivault-primary animate-spin" />
          <p className="text-body text-slate-800">{t('Checking the pass…')}</p>
          <p className="text-caption text-slate-500">{t('Identity, your verification, what is shared, expiry and revocation are checked before any record is shown.')}</p>
        </div>
      )}

      {phase === 'confirm' && result && p && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-xl border border-teal-200 bg-teal-50/60">
            <UserRound className="w-8 h-8 text-medivault-primary shrink-0" />
            <div>
              <p className="text-card-title text-slate-900">{p.name}</p>
              <p className="text-secondary text-slate-700">
                {[p.age != null ? t('{0} years', p.age) : null, p.gender ? genderLabel(p.gender) : null, p.blood_group && p.blood_group !== 'UNKNOWN' ? t('Blood group {0}', p.blood_group) : null]
                  .filter(Boolean)
                  .join(' · ') || t('Age and gender not recorded')}
              </p>
              {p.family_member && (
                <p className="text-secondary text-amber-900">
                  {t('{0} on {1}\'s account', relationshipTitle(p.family_member.relationship), p.account_holder_name)}
                </p>
              )}
              <p className="text-caption text-slate-500">{t('Mobile on the account: {0}', p.phone)}</p>
            </div>
          </div>
          <div className="text-secondary text-slate-700">
            <p>
              <strong>{t('Shared:')}</strong> {shared.join(' · ')}
            </p>
            <p>
              <strong>{t('Pass ends:')}</strong> {t('{0} (read-only; the patient can revoke it)', new Date(result.expires_at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }))}
            </p>
          </div>
          <p className="text-caption text-slate-600 flex items-start gap-1">
            <ShieldCheck className="w-4 h-4 shrink-0 text-medivault-primary" /> {t('Check name and age with the person in front of you before opening.')}
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={handleClose} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700 hover:bg-slate-50">
              {t('Not this patient')}
            </button>
            <button
              type="button"
              onClick={() => {
                onScanSuccess(result);
                handleClose();
              }}
              className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
            >
              {t('Open consultation')}
            </button>
          </div>
          <p className="text-caption text-slate-500">{t('If this is the wrong person, ask them to revoke the pass from their phone.')}</p>
        </div>
      )}

      {phase === 'capture' && (
        <div className="space-y-4">
          <div role="tablist" aria-label={t('How to read the pass')} className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl">
            {(
              [
                ['camera', Camera, t('Camera')],
                ['paste', Keyboard, t('Enter code')],
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={method === key}
                onClick={() => {
                  setMethod(key);
                  if (key === 'camera') setCam('idle');
                }}
                className={`flex items-center justify-center gap-1.5 min-h-touch rounded-lg text-label ${method === key ? 'bg-white shadow-sm text-slate-900' : 'text-slate-600'}`}
              >
                <Icon className="w-4 h-4" /> {label}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-secondary flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {method === 'camera' ? (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[4/3]">
                <video ref={videoRef} className="w-full h-full object-cover" playsInline muted aria-label={t('Camera preview')} />
                <canvas ref={canvasRef} className="hidden" />
                {cam === 'live' && <div className="absolute inset-[18%] border-2 border-white/80 rounded-xl pointer-events-none" aria-hidden="true" />}
                {cam !== 'live' && (
                  <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-white text-secondary">
                    {cam === 'starting' || cam === 'idle'
                      ? t('Starting camera…')
                      : cam === 'denied'
                      ? t('Camera access was blocked. Allow the camera in your browser settings, or enter the code instead.')
                      : cam === 'nocamera'
                      ? t('No camera found on this device. Enter the code instead.')
                      : cam === 'unsupported'
                      ? t('This browser cannot use the camera here. Enter the code instead.')
                      : t('The camera could not start. Enter the code instead.')}
                  </div>
                )}
              </div>
              <p className="text-caption text-slate-500">{t('Hold the patient\'s QR pass inside the frame. It is read automatically.')}</p>
              {['denied', 'nocamera', 'unsupported', 'error'].includes(cam) && (
                <button type="button" onClick={() => setMethod('paste')} className="text-label text-medivault-primaryDark hover:underline">
                  {t('Enter the code instead')}
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                validate(tokenInput);
              }}
              className="space-y-3"
            >
              <label className="block">
                <span className="block text-caption text-slate-600 mb-1">{t('Code from the patient\'s pass')}</span>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder={t('Paste raw token or medivault://consultation?token=...')}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl text-secondary font-mono focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={handleClose} className="px-4 min-h-touch border border-slate-300 rounded-xl text-label text-slate-700 hover:bg-slate-50">
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!tokenInput.trim()}
                  className="px-5 min-h-touch bg-medivault-primary text-white rounded-xl text-label hover:bg-medivault-primaryDark disabled:opacity-50"
                >
                  {t('Authorize & Unlock')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
};
