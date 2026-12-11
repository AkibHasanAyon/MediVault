import React, { useEffect, useState } from 'react';
import { FileText, ClipboardList, ExternalLink, ChevronLeft, FileDown, SlidersHorizontal, FlaskConical } from 'lucide-react';
import { AlertRangesEditor } from './AlertRangesEditor';
import { LabOrdersPanel, PatientReportPanel } from './ConsultationLabAndReport';
import { DoctorScanResult } from '../../api/sharing';
import { documentsApi, MedicalDocument, openDocumentFile } from '../../api/documents';
import { prescriptionsApi, PrescriptionSummary } from '../../api/prescriptions';
import { EmptyState, ErrorRetry, LoadingBlock, ProvenanceBadge } from '../common/States';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, dateLocale } from '../../i18n';
import { docTypeLabel, entityGroupLabel } from '../patient/recordUtils';

type Tab = 'RECORDS' | 'RX' | 'RANGES' | 'LABS' | 'REPORT';

/**
 * Consultation workspace under the brief (Designs D03/D07): the records the patient shared and
 * this doctor's past prescriptions for them. Opening a record or its original file is recorded
 * in the patient's audit trail by the backend.
 */
export const ConsultationWorkspace: React.FC<{ scan: DoctorScanResult }> = ({ scan }) => {
  const [tab, setTab] = useState<Tab>('RECORDS');
  const [openDoc, setOpenDoc] = useState<MedicalDocument | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [rx, setRx] = useState<PrescriptionSummary[] | null>(null);
  const [rxError, setRxError] = useState<string | null>(null);

  useEffect(() => {
    setOpenDoc(null);
    setRx(null);
  }, [scan.share_id]);

  useEffect(() => {
    if (tab !== 'RX' || rx !== null) return;
    prescriptionsApi
      .listPrescriptions()
      .then((all) => setRx(all.filter((r) => r.patient === scan.patient.id).sort((a, b) => b.created_at.localeCompare(a.created_at))))
      .catch((err) => setRxError(getApiErrorMessage(err, t('Past prescriptions could not be loaded.'))));
  }, [tab, rx, scan.patient.id]);

  const open = async (id: string) => {
    setDocError(null);
    setLoadingId(id);
    try {
      setOpenDoc(await documentsApi.getDocument(id));
    } catch (err) {
      setDocError(getApiErrorMessage(err, t('This record could not be opened. The share may have ended.')));
    } finally {
      setLoadingId(null);
    }
  };

  const docs = scan.permitted_documents || [];

  return (
    <section className="bg-white rounded-card border border-slate-200">
      <div role="tablist" className="flex border-b border-slate-200 px-2 overflow-x-auto">
        {(
          [
            ['RECORDS', t('Shared records ({0})', docs.length), FileText],
            ['RX', t('Your past prescriptions'), ClipboardList],
            ['RANGES', t('Alert ranges'), SlidersHorizontal],
            ['LABS', t('Lab tests'), FlaskConical],
            ['REPORT', t('Report'), FileText],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-4 min-h-touch text-label border-b-2 -mb-px whitespace-nowrap ${
              tab === key ? 'border-medivault-primary text-medivault-primaryDark' : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5">
        {tab === 'RECORDS' &&
          (openDoc ? (
            <div className="space-y-3">
              <button onClick={() => setOpenDoc(null)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                <ChevronLeft className="w-4 h-4" /> {t('All shared records')}
              </button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-card-title text-slate-900">{openDoc.title || t('Untitled record')}</h3>
                  <p className="text-caption text-slate-500">
                    {docTypeLabel(openDoc.document_type)} · {openDoc.document_date || t('Date unknown')}
                    {openDoc.issuing_doctor_name ? ` · ${openDoc.issuing_doctor_name}` : ''}
                  </p>
                  <div className="mt-1">
                    <ProvenanceBadge kind={openDoc.user_confirmed ? 'USER_CONFIRMED' : 'AI_UNVERIFIED'} />
                  </div>
                </div>
                {openDoc.file_url && (
                  <button
                    onClick={() =>
                      openDocumentFile(openDoc.file_url).catch((err) => setDocError(getApiErrorMessage(err, t('The original file could not be opened.'))))
                    }
                    className="flex items-center gap-1.5 px-4 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-4 h-4" /> {t('Original file')}
                  </button>
                )}
              </div>
              {docError && <ErrorRetry message={docError} />}
              {(openDoc.extracted_entities || []).length === 0 ? (
                <p className="text-secondary text-slate-500">{t('No structured findings were extracted from this record.')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-secondary">
                    <thead className="text-caption text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-3">{t('Finding')}</th>
                        <th className="py-2 pr-3">{t('Value')}</th>
                        <th className="py-2 pr-3">{t('Reference')}</th>
                        <th className="py-2">{t('Type')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(openDoc.extracted_entities || []).map((e, i) => (
                        <tr key={e.id || i} className={e.is_abnormal ? 'text-rose-800' : 'text-slate-800'}>
                          <td className="py-2 pr-3 font-semibold">{e.entity_name || e.normalized_name}</td>
                          <td className="py-2 pr-3">
                            {e.entity_value} {e.unit}
                            {e.is_abnormal ? t(' (flagged abnormal)') : ''}
                          </td>
                          <td className="py-2 pr-3 text-slate-500">{e.reference_range || '—'}</td>
                          <td className="py-2 text-caption text-slate-500">{entityGroupLabel(e.entity_type)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : docs.length === 0 ? (
            <EmptyState title={t('No records in this share')} description={t('The patient chose not to share documents, or has none.')} />
          ) : (
            <>
              {docError && <ErrorRetry message={docError} />}
              <ul className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button
                      onClick={() => open(d.id)}
                      disabled={loadingId === d.id}
                      className="w-full py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 rounded-lg px-2"
                    >
                      <span className="text-body font-semibold text-slate-900">{d.title || t('Untitled record')}</span>
                      <span className="text-caption text-slate-500">
                        {docTypeLabel(d.document_type)} · {d.document_date || t('Date unknown')} ·{' '}
                        {d.user_confirmed ? t('User-confirmed') : t('Unverified extraction')}
                        {loadingId === d.id ? t(' · opening…') : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ))}

        {tab === 'RX' &&
          (rxError ? (
            <ErrorRetry message={rxError} />
          ) : rx === null ? (
            <LoadingBlock />
          ) : rx.length === 0 ? (
            <EmptyState title={t('You have not prescribed for this patient before')} />
          ) : (
            <ul className="space-y-2">
              {rx.map((r) => (
                <li key={r.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-body font-semibold text-slate-900">
                      {new Date(r.created_at).toLocaleDateString(dateLocale())} · {r.diagnosis}
                    </p>
                    <p className="text-caption text-slate-600">
                      {r.medications.map((m) => `${m.brand_name} ${m.strength} (${m.frequency}, ${m.duration_days}d)`).join(' · ')}
                    </p>
                    {r.follow_up_notes && <p className="text-caption text-slate-500">{t('Advice: {0}', r.follow_up_notes)}</p>}
                  </div>
                  <button
                    onClick={() => prescriptionsApi.downloadPdf(r.id).catch(() => undefined)}
                    className="flex items-center gap-1 px-3 min-h-touch rounded-xl border border-slate-200 text-label text-slate-700 hover:bg-slate-50"
                  >
                    <FileDown className="w-4 h-4" /> {t('PDF')}
                  </button>
                </li>
              ))}
            </ul>
          ))}
        {tab === 'RANGES' && <AlertRangesEditor patientId={scan.patient.id} patientName={scan.patient.name} />}
        {tab === 'LABS' && <LabOrdersPanel patientId={scan.patient.id} patientName={scan.patient.name} />}
        {tab === 'REPORT' && <PatientReportPanel patientId={scan.patient.id} patientName={scan.patient.name} />}
      </div>
    </section>
  );
};
