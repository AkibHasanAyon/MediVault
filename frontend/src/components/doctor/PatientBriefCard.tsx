import React, { useEffect, useState } from 'react';
import { Zap, Activity, AlertTriangle, Pill, FileText, Clock, ShieldOff, Sparkles, Info } from 'lucide-react';
import { DoctorScanResult } from '../../api/sharing';

interface PatientBriefCardProps {
  /** Result of a successful QR scan; null until the doctor scans a patient's pass. */
  scan: DoctorScanResult | null;
  /** Called once the share's expires_at passes so the page can drop the patient context. */
  onExpired?: () => void;
}

/** Below this many 90-day readings the mean is withheld: one or two values are not a trend. */
const MIN_READINGS_FOR_MEAN = 3;

const BP_STAGE_LABEL: Record<string, string> = {
  NORMAL: 'Normal range',
  STAGE_1_HYPERTENSION: 'Stage 1 range',
  STAGE_2_HYPERTENSION: 'Stage 2 range',
  HYPERTENSIVE_CRISIS: 'Crisis range',
};

const PROVENANCE_LABEL: Record<string, string> = {
  CLINICIAN_AUTHORED: 'Clinician-authored',
  OCR_EXTRACTED: 'AI-extracted',
  MANUAL_ENTRY: 'Patient-entered',
};

/** Seconds until expiresAt, computed on every render (a 1 s tick keeps it moving). */
const useSecondsLeft = (expiresAt: string | undefined) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : 0;
};

const hasAllergies = (text: string | null | undefined) =>
  !!text && !/^\s*(none|no known|nil|n\/a|not reported|none reported)\b/i.test(text);

const fmt = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export const PatientBriefCard: React.FC<PatientBriefCardProps> = ({ scan, onExpired }) => {
  const secondsLeft = useSecondsLeft(scan?.expires_at);
  const expired = !!scan && secondsLeft <= 0;

  useEffect(() => {
    if (expired && onExpired) onExpired();
  }, [expired, onExpired]);

  if (!scan) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400">
        <Zap className="w-8 h-8 mx-auto mb-2 opacity-40 text-teal-600" />
        <h4 className="text-sm font-semibold text-slate-600">No patient record unlocked</h4>
        <p className="text-xs text-slate-400 mt-1">
          Scan the patient's consultation QR pass to load their brief. Records are only available while the
          patient's share is active.
        </p>
      </div>
    );
  }

  if (expired) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center">
        <ShieldOff className="w-8 h-8 mx-auto mb-2 text-amber-500" />
        <h4 className="text-sm font-semibold text-slate-700">Consultation share expired</h4>
        <p className="text-xs text-slate-500 mt-1">
          {scan.patient.name}'s records are no longer available. Ask the patient for a new QR pass to continue.
        </p>
      </div>
    );
  }

  const brief = scan.ten_second_brief;
  const scope = scan.permitted_scope;
  const readings = brief.glucose_readings_90d;
  const enoughReadings = readings === undefined ? brief.glucose_90_day_avg_mmol != null : readings >= MIN_READINGS_FOR_MEAN;
  const isAi = brief.synthesis_source !== 'TEMPLATE';
  const notShared = [
    !scope.vitals_90d && '90-day vitals and danger alerts',
    !scope.active_medications && 'Medication list',
    !scope.all_documents && (scope.specific_document_ids?.length ? 'Documents other than the selected ones' : 'Documents'),
  ].filter(Boolean) as string[];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
      {/* Patient identity */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 mb-4">
        <div>
          <h3 className="text-lg font-bold text-medivault-navy">{scan.patient.name}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {scan.patient.phone}
            {scan.patient.blood_group && scan.patient.blood_group !== 'UNKNOWN' ? ` • Blood group ${scan.patient.blood_group}` : ''}
          </p>
          <p className={`text-xs mt-1 font-semibold ${hasAllergies(scan.patient.known_allergies) ? 'text-rose-700' : 'text-slate-500'}`}>
            Allergies: {scan.patient.known_allergies || 'Not recorded'}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <span className="flex items-center space-x-1.5 px-3 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-semibold">
            <Clock className="w-3.5 h-3.5" />
            <span>Share expires in {fmt(secondsLeft)}</span>
          </span>
          <span className="text-[11px] text-slate-400">Read-only • patient-granted scope</span>
        </div>
      </div>

      {/* Vitals (90 days) */}
      {scope.vitals_90d ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">90-day glucose mean</span>
            {enoughReadings && brief.glucose_90_day_avg_mmol != null ? (
              <span className="text-lg font-bold text-slate-900 mt-0.5 block">{brief.glucose_90_day_avg_mmol} mmol/L</span>
            ) : (
              <span className="text-sm font-semibold text-slate-500 mt-1 block">Mean withheld</span>
            )}
            <span className="text-[11px] text-slate-500">
              {readings === undefined ? '' : `${readings} reading${readings === 1 ? '' : 's'}`}
              {!enoughReadings && readings !== undefined ? ` (needs ${MIN_READINGS_FOR_MEAN}+)` : ''}
            </span>
          </div>
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
            <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">Latest blood pressure</span>
            <span className="text-lg font-bold text-slate-900 mt-0.5 block">{brief.latest_bp}</span>
            {brief.latest_bp !== 'Not recorded' && (
              <span className="text-[11px] text-slate-500">{BP_STAGE_LABEL[brief.bp_stage] || brief.bp_stage}</span>
            )}
          </div>
          <div
            className={`p-3 rounded-xl border ${
              brief.danger_alerts_count_90d > 0 ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-slate-50 border-slate-100 text-slate-800'
            }`}
          >
            <span className="text-[11px] font-bold uppercase tracking-wider block">Danger alerts (90 days)</span>
            <span className="text-lg font-bold mt-0.5 flex items-center gap-1.5">
              {brief.danger_alerts_count_90d > 0 && <AlertTriangle className="w-4 h-4" />}
              {brief.danger_alerts_count_90d}
            </span>
          </div>
        </div>
      ) : null}

      {/* Summary — labelled by where it came from */}
      <div className="mb-5 bg-teal-50/50 border border-teal-100 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h4 className="text-xs font-bold text-teal-900 uppercase tracking-wider flex items-center space-x-1">
            {isAi ? <Sparkles className="w-3.5 h-3.5 text-medivault-primary" /> : <Activity className="w-3.5 h-3.5 text-medivault-primary" />}
            <span>{isAi ? 'AI synthesis' : 'Automated summary'}</span>
          </h4>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-teal-200 text-teal-800">
            {isAi ? 'AI-generated • not a diagnosis • verify before use' : 'Computed from shared data • not AI-generated'}
          </span>
        </div>
        <ul className="space-y-1.5 text-xs text-slate-700">
          {brief.ai_three_bullet_summary?.length ? (
            brief.ai_three_bullet_summary.map((bullet, idx) => (
              <li key={idx} className="flex items-start space-x-2">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-600 mt-1.5 shrink-0" />
                <span>{bullet.replace(/^[•\-*]\s*/, '')}</span>
              </li>
            ))
          ) : (
            <li className="text-xs text-slate-500 italic">No summary available.</li>
          )}
        </ul>
        <p className="text-[11px] text-slate-400 mt-2">Generated {new Date(brief.generated_at).toLocaleString()}</p>
      </div>

      {/* Medications */}
      {scope.active_medications && (
        <div className="mb-5">
          <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 flex items-center space-x-1">
            <Pill className="w-3.5 h-3.5 text-slate-500" />
            <span>Active medications ({scan.active_medications.length})</span>
          </h4>
          {scan.active_medications.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {scan.active_medications.map((med) => (
                <div key={med.id} className="p-2 bg-slate-50 border border-slate-200/60 rounded-lg text-xs">
                  <span className="font-bold text-slate-800">
                    {med.name} {med.strength}
                  </span>
                  {med.generic_name && <span className="text-[11px] text-slate-500 block">Generic: {med.generic_name}</span>}
                  <span className="text-[11px] text-teal-700 font-mono font-medium">{med.dosage_pattern}</span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    {PROVENANCE_LABEL[med.provenance || ''] || 'Source unknown'}
                    {med.review_status === 'PENDING_REVIEW' ? ' • not yet confirmed by patient' : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No active medications on file.</p>
          )}
        </div>
      )}

      {/* Shared documents */}
      {(scope.all_documents || scope.specific_document_ids?.length > 0) && (
        <div className="mb-5">
          <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 flex items-center space-x-1">
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            <span>Shared records ({scan.permitted_documents.length})</span>
          </h4>
          {scan.permitted_documents.length ? (
            <ul className="divide-y divide-slate-100 border border-slate-100 rounded-lg text-xs">
              {scan.permitted_documents.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="font-semibold text-slate-800">{doc.title || 'Untitled record'}</span>
                  <span className="text-[11px] text-slate-500">
                    {doc.document_type?.replace(/_/g, ' ')} • {doc.document_date || 'Date unknown'}
                    {doc.user_confirmed ? ' • User-confirmed' : ' • Unverified extraction'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No records in this share.</p>
          )}
        </div>
      )}

      {/* What the patient did not share */}
      {notShared.length > 0 && (
        <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 text-slate-400" />
          <span>
            <strong>Not included in this share:</strong> {notShared.join(', ')}.
          </span>
        </div>
      )}
    </div>
  );
};
