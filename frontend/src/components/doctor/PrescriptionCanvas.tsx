import React, { useMemo, useState } from 'react';
import { Plus, Trash2, AlertTriangle, FileDown, Sparkles, Check, Info, AlertCircle } from 'lucide-react';
import { PrescribedMedicine, DrugInteractionResult, prescriptionsApi } from '../../api/prescriptions';
import { getApiErrorMessage } from '../../utils/apiError';
import { Modal } from '../common/Modal';

interface PrescriptionCanvasProps {
  /** PatientProfile id of the patient whose active share authorises this prescription. */
  patientId: string;
  patientName: string;
  /** Family member the share was issued for (must match, PRD FAM-5). */
  familyMemberId?: string | null;
  clinicId?: string | null;
  onSuccess: (rxId: string) => void;
}

const TIMING_OPTIONS = ['After Food', 'Before Food', 'With Food', 'Any Time'];

const SEVERITY_STYLE: Record<string, string> = {
  CONTRAINDICATED: 'bg-rose-100 text-rose-800 border-rose-300',
  SEVERE: 'bg-orange-100 text-orange-800 border-orange-300',
  MODERATE: 'bg-amber-100 text-amber-800 border-amber-300',
  INFO: 'bg-sky-100 text-sky-800 border-sky-300',
};

const emptyMedicine = (): PrescribedMedicine => ({
  brand_name: '',
  generic_name: '',
  strength: '',
  dosage_form: 'Tablet',
  frequency: '1+0+1',
  timing_relation: 'After Food',
  duration_days: 7,
  special_instructions: '',
});

/** Local (Asia/Dhaka for our users) calendar date N days from today as YYYY-MM-DD. */
const dateInDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const PrescriptionCanvas: React.FC<PrescriptionCanvasProps> = ({
  patientId,
  patientName,
  familyMemberId = null,
  clinicId = null,
  onSuccess,
}) => {
  const [complaints, setComplaints] = useState('');
  const [findings, setFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [advice, setAdvice] = useState('');
  const [followUpDays, setFollowUpDays] = useState<string>('');
  const [overrideNotes, setOverrideNotes] = useState('');
  const [medications, setMedications] = useState<PrescribedMedicine[]>([]);

  const [interactionResult, setInteractionResult] = useState<DrugInteractionResult | null>(null);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const [isCheckingInteractions, setIsCheckingInteractions] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdRxId, setCreatedRxId] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewResult, setReviewResult] = useState<DrugInteractionResult | null>(null);
  const [savedFollowUp, setSavedFollowUp] = useState<string | null>(null);

  const generics = useMemo(
    () => medications.map((m) => (m.generic_name || m.brand_name).trim()).filter(Boolean),
    [medications],
  );
  const genericsKey = generics.map((g) => g.toLowerCase()).sort().join('|');
  const checkIsCurrent = !!interactionResult && checkedFor === genericsKey;
  const needsOverride = checkIsCurrent && interactionResult!.has_contraindicated;

  const addMedicine = () => setMedications((prev) => [...prev, emptyMedicine()]);
  const removeMedicine = (index: number) => setMedications((prev) => prev.filter((_, i) => i !== index));
  const updateMedicine = (index: number, field: keyof PrescribedMedicine, value: string | number) => {
    setMedications((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const runInteractionCheck = async (): Promise<DrugInteractionResult | null> => {
    if (generics.length === 0) return null;
    setIsCheckingInteractions(true);
    setCheckError(null);
    try {
      const res = await prescriptionsApi.checkInteractions({ patient_id: patientId, generics });
      setInteractionResult(res);
      setCheckedFor(genericsKey);
      return res;
    } catch (err) {
      setCheckError(getApiErrorMessage(err, 'Interaction check failed. Verify interactions manually.'));
      return null;
    } finally {
      setIsCheckingInteractions(false);
    }
  };

  const handleSavePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    // Always finalize against an interaction check of exactly these medicines.
    const result = checkIsCurrent ? interactionResult : await runInteractionCheck();
    if (!result) {
      setSubmitError('The interaction check did not run. Fix the problem above, or verify interactions manually and try again.');
      return;
    }
    if (result.has_contraindicated && !overrideNotes.trim()) {
      setSubmitError('This prescription contains a contraindicated combination. Enter a clinical override note to continue.');
      return;
    }

    // Design D10: show a final review before signing.
    setReviewResult(result);
    setReviewOpen(true);
  };

  const signAndSend = async () => {
    const result = reviewResult;
    if (!result) return;
    const days = parseInt(followUpDays, 10);
    setIsSubmitting(true);
    try {
      const res = await prescriptionsApi.createPrescription({
        patient: patientId,
        family_member: familyMemberId,
        clinic: clinicId || null,
        chief_complaints: complaints.trim(),
        clinical_findings: findings.trim(),
        diagnosis: diagnosis.trim(),
        follow_up_date: Number.isFinite(days) && days > 0 ? dateInDays(days) : null,
        follow_up_notes: advice.trim(),
        clinical_override_notes: result.has_contraindicated ? overrideNotes.trim() : '',
        medications: medications.map((m) => ({
          ...m,
          brand_name: m.brand_name.trim(),
          generic_name: m.generic_name.trim(),
          strength: m.strength.trim(),
          frequency: m.frequency.trim(),
          duration_days: Number.isFinite(m.duration_days) && m.duration_days > 0 ? m.duration_days : 1,
        })),
      });
      setCreatedRxId(res.id);
      setSavedFollowUp(res.follow_up_date || null);
      setReviewOpen(false);
      onSuccess(res.id);
    } catch (err) {
      setReviewOpen(false);
      setSubmitError(getApiErrorMessage(err, 'Could not save the prescription.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!createdRxId) return;
    setPdfError(null);
    try {
      await prescriptionsApi.downloadPdf(createdRxId);
    } catch (err) {
      setPdfError(getApiErrorMessage(err, 'Could not download the PDF.'));
    }
  };

  const locked = !!createdRxId;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap gap-3 items-center justify-between pb-4 border-b border-slate-200 mb-6">
        <div>
          <h3 className="text-lg font-bold text-medivault-navy">Digital Prescription Writer</h3>
          <p className="text-xs text-slate-500">
            Prescribing for <strong>{patientName}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={runInteractionCheck}
          disabled={isCheckingInteractions || generics.length === 0 || locked}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 transition disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5 text-medivault-primary" />
          <span>{isCheckingInteractions ? 'Checking...' : 'Check Drug Interactions'}</span>
        </button>
      </div>

      {checkError && (
        <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs mb-6 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{checkError}</span>
        </div>
      )}

      {interactionResult && !checkIsCurrent && !locked && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs mb-6">
          The medicine list changed since the last interaction check. It will be re-checked when you finalize.
        </div>
      )}

      <form onSubmit={handleSavePrescription}>
        {/* Interaction results (inside the form so the override note is part of it) */}
        {checkIsCurrent && interactionResult && (
          interactionResult.interactions.length > 0 ? (
            <div
              className={`p-4 rounded-xl border mb-6 ${
                interactionResult.has_contraindicated
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : interactionResult.has_severe
                  ? 'bg-orange-50 border-orange-300 text-orange-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="flex items-center space-x-2 font-bold text-xs mb-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {interactionResult.interactions_count} known interaction
                  {interactionResult.interactions_count === 1 ? '' : 's'} found
                </span>
              </div>
              <div className="space-y-2 text-xs">
                {interactionResult.interactions.map((int, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-white/80 border border-slate-200/60">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-semibold capitalize">
                        {int.drug_a} + {int.drug_b}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[11px] font-bold ${SEVERITY_STYLE[int.severity] || ''}`}>
                        {int.severity}
                      </span>
                    </div>
                    <p>{int.clinical_effect}</p>
                    <p className="mt-1 text-slate-600">
                      <strong>Management:</strong> {int.management_advice}
                    </p>
                    {int.involves_existing_medication && (
                      <p className="mt-1 text-[11px] font-semibold">Involves a medicine the patient is already taking.</p>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[11px] mt-2 opacity-80">
                Checked against MediVault's limited local interaction table only. Verify against a full reference.
              </p>

              {needsOverride && (
                <div className="mt-3 pt-3 border-t border-rose-200">
                  <label className="block text-xs font-bold text-rose-800 mb-1">
                    Clinical override note (required to prescribe a contraindicated combination)
                  </label>
                  <textarea
                    required
                    rows={2}
                    disabled={locked}
                    placeholder="State the clinical rationale and monitoring plan..."
                    value={overrideNotes}
                    onChange={(e) => setOverrideNotes(e.target.value)}
                    className="w-full p-2 text-xs border border-rose-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 text-xs mb-6 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>
                {interactionResult.message ||
                  'No interaction found in MediVault’s limited reference table. This is not a safety confirmation — verify manually before prescribing.'}
              </span>
            </div>
          )
        )}

        <fieldset disabled={locked} className="contents">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            {/* Left Column: Complaints, O/E, Diagnosis */}
            <div className="space-y-4 lg:border-r lg:border-slate-100 lg:pr-6">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Chief Complaints (C/C)</label>
                <textarea
                  required
                  rows={3}
                  value={complaints}
                  placeholder="e.g. Fever for 3 days, cough..."
                  onChange={(e) => setComplaints(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">On Examination (O/E)</label>
                <textarea
                  rows={2}
                  value={findings}
                  placeholder="e.g. BP: 120/80 mmHg, Chest: Clear, Temp: 98.4 F..."
                  onChange={(e) => setFindings(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Diagnosis (Dx)</label>
                <input
                  type="text"
                  required
                  value={diagnosis}
                  placeholder="e.g. Essential Hypertension, Type-2 Diabetes..."
                  onChange={(e) => setDiagnosis(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Right Column: Rx Medications */}
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-2xl font-serif font-black text-medivault-navy">℞</span>
                <button
                  type="button"
                  onClick={addMedicine}
                  className="flex items-center space-x-1 px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Medicine</span>
                </button>
              </div>

              <div className="space-y-3">
                {medications.length === 0 ? (
                  <div className="p-8 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-slate-400">
                    <p className="text-xs font-semibold text-slate-600">No medicines added yet</p>
                    <p className="text-[11px] text-slate-500 mt-1 mb-3">A prescription needs at least one medicine.</p>
                    <button
                      type="button"
                      onClick={addMedicine}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 bg-teal-50 text-medivault-primary border border-teal-200 rounded-lg text-xs font-bold hover:bg-teal-100 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add First Medicine</span>
                    </button>
                  </div>
                ) : (
                  medications.map((med, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          aria-label="Brand name"
                          placeholder="Brand Name (e.g. Napa)"
                          required
                          value={med.brand_name}
                          onChange={(e) => updateMedicine(idx, 'brand_name', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs font-bold"
                        />
                        <input
                          type="text"
                          aria-label="Generic name"
                          placeholder="Generic (e.g. Paracetamol)"
                          required
                          value={med.generic_name}
                          onChange={(e) => updateMedicine(idx, 'generic_name', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs"
                        />
                        <input
                          type="text"
                          aria-label="Strength"
                          placeholder="Strength (e.g. 500mg)"
                          required
                          value={med.strength}
                          onChange={(e) => updateMedicine(idx, 'strength', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <select
                          aria-label="Dosage form"
                          value={med.dosage_form}
                          onChange={(e) => updateMedicine(idx, 'dosage_form', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs"
                        >
                          <option value="Tablet">Tablet</option>
                          <option value="Capsule">Capsule</option>
                          <option value="Syrup">Syrup</option>
                          <option value="Injection">Injection</option>
                        </select>
                        <input
                          type="text"
                          aria-label="Frequency"
                          placeholder="Frequency: 1+0+1"
                          required
                          value={med.frequency}
                          onChange={(e) => updateMedicine(idx, 'frequency', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                        />
                        <select
                          aria-label="Timing"
                          value={med.timing_relation}
                          onChange={(e) => updateMedicine(idx, 'timing_relation', e.target.value)}
                          className="p-2 border border-slate-300 rounded-lg text-xs"
                        >
                          {TIMING_OPTIONS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center space-x-1">
                          <input
                            type="number"
                            min={1}
                            aria-label="Duration in days"
                            placeholder="Days"
                            value={Number.isFinite(med.duration_days) ? med.duration_days : ''}
                            onChange={(e) => updateMedicine(idx, 'duration_days', parseInt(e.target.value, 10))}
                            className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                          />
                          <span className="text-[11px] text-slate-500">days</span>
                          <button
                            type="button"
                            aria-label="Remove medicine"
                            onClick={() => removeMedicine(idx)}
                            className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        aria-label="Special instructions"
                        placeholder="Special instructions (optional)"
                        value={med.special_instructions}
                        onChange={(e) => updateMedicine(idx, 'special_instructions', e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                  ))
                )}
              </div>

              {/* Advice & Follow-Up */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Advice & follow-up notes</label>
                  <input
                    type="text"
                    value={advice}
                    placeholder="e.g. Review after 3 months with HbA1c report"
                    onChange={(e) => setAdvice(e.target.value)}
                    className="w-full p-2.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Follow-up in (days)</label>
                  <input
                    type="number"
                    min={1}
                    value={followUpDays}
                    placeholder="Optional"
                    onChange={(e) => setFollowUpDays(e.target.value)}
                    className="w-full p-2.5 text-xs border border-slate-300 rounded-lg"
                  />
                  {parseInt(followUpDays, 10) > 0 && (
                    <span className="text-[11px] text-slate-500">Due {dateInDays(parseInt(followUpDays, 10))}</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </fieldset>

        {submitError && (
          <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs mb-4 flex items-start gap-2 whitespace-pre-line">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap gap-3 items-center justify-between pt-4 border-t border-slate-100">
          {createdRxId ? (
            <div className="flex flex-wrap items-start gap-3">
              <ul className="text-xs space-y-1">
                <li className="flex items-center gap-1.5 text-emerald-700 font-bold">
                  <Check className="w-4 h-4" /> Signed and saved to {patientName}’s record
                </li>
                <li className="flex items-center gap-1.5 text-slate-700">
                  <Check className="w-4 h-4 text-emerald-600" /> {medications.length} medicine{medications.length === 1 ? '' : 's'} sent to the
                  patient’s list — reminders start after the patient confirms them
                </li>
                <li className="flex items-center gap-1.5 text-slate-700">
                  <Info className="w-4 h-4 text-sky-600" /> A notice is sent to the patient’s phone/email on file (delivery is not confirmed)
                </li>
                <li className="flex items-center gap-1.5 text-slate-700">
                  <Info className="w-4 h-4 text-sky-600" /> {savedFollowUp ? `Follow-up due ${savedFollowUp}` : 'No follow-up date set'}
                </li>
              </ul>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="flex items-center space-x-1 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800"
              >
                <FileDown className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
              {pdfError && <span className="text-xs text-rose-700">{pdfError}</span>}
            </div>
          ) : (
            <div className="text-xs text-slate-500 max-w-md">
              Medicines are added to the patient’s list as “awaiting review”. Reminders start only after the patient
              confirms them.
            </div>
          )}

          {!createdRxId && (
            <button
              type="submit"
              disabled={isSubmitting || isCheckingInteractions || medications.length === 0}
              className="px-6 py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 transition shadow-sm disabled:opacity-50"
            >
              {isSubmitting ? 'Saving…' : isCheckingInteractions ? 'Checking interactions…' : 'Sign & Finalize Prescription'}
            </button>
          )}
        </div>
      </form>
      <Modal isOpen={reviewOpen} onClose={() => !isSubmitting && setReviewOpen(false)} title="Review before signing" maxWidth="lg">
        <div className="space-y-4 text-sm">
          <p className="text-xs text-slate-500">
            Prescribing for <strong className="text-slate-900">{patientName}</strong>. Check everything — once signed, the
            prescription is sent to the patient.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-slate-500">Complaints</dt>
            <dd className="text-slate-900">{complaints || '—'}</dd>
            {findings && (
              <>
                <dt className="text-slate-500">Examination</dt>
                <dd className="text-slate-900">{findings}</dd>
              </>
            )}
            <dt className="text-slate-500">Diagnosis</dt>
            <dd className="text-slate-900 font-semibold">{diagnosis}</dd>
            <dt className="text-slate-500">Advice</dt>
            <dd className="text-slate-900">{advice || '—'}</dd>
            <dt className="text-slate-500">Follow-up</dt>
            <dd className="text-slate-900">{parseInt(followUpDays, 10) > 0 ? `In ${followUpDays} days (${dateInDays(parseInt(followUpDays, 10))})` : 'None'}</dd>
          </dl>
          <table className="w-full text-left text-xs border border-slate-200 rounded-lg overflow-hidden">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="p-2">Medicine</th>
                <th className="p-2">Dose</th>
                <th className="p-2">Timing</th>
                <th className="p-2">Days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {medications.map((m, i) => (
                <tr key={i}>
                  <td className="p-2">
                    <span className="font-semibold text-slate-900">
                      {m.dosage_form} {m.brand_name} {m.strength}
                    </span>
                    <span className="block text-slate-500">{m.generic_name}</span>
                  </td>
                  <td className="p-2 font-mono">{m.frequency}</td>
                  <td className="p-2">
                    {m.timing_relation}
                    {m.special_instructions ? ` · ${m.special_instructions}` : ''}
                  </td>
                  <td className="p-2">{m.duration_days}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {reviewResult && (
            <p
              className={`text-xs p-2.5 rounded-lg border ${
                reviewResult.has_contraindicated
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : reviewResult.interactions_count > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-sky-50 border-sky-200 text-sky-900'
              }`}
            >
              {reviewResult.has_contraindicated
                ? `Contraindicated combination — your override note: “${overrideNotes.trim()}”`
                : reviewResult.interactions_count > 0
                ? `${reviewResult.interactions_count} known interaction(s) reviewed.`
                : 'No interaction in MediVault’s limited table — not a safety confirmation.'}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setReviewOpen(false)}
              className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to edit
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={signAndSend}
              className="px-5 py-2 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 disabled:opacity-50"
            >
              {isSubmitting ? 'Signing…' : 'Sign & send to patient'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
