import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Calendar,
  Sparkles,
  Bot,
  Stethoscope,
  Building,
  Check,
  FileUp,
  Plus,
  X,
  Layers,
  Files,
  FileImage,
  RefreshCw,
  Loader2,
  Clock,
  ArrowRight,
  CalendarRange,
  GitCompare,
} from 'lucide-react';
import { MedicalDocument, documentsApi } from '../../api/documents';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { DOC_TYPES } from './recordUtils';
import { Modal } from '../common/Modal';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, msg } from '../../i18n';
import { relationshipLabel } from '../../utils/labels';

interface DocumentVaultProps {
  documents: MedicalDocument[];
  onRefresh: () => void;
}

const TYPE_FILTERS: Array<{ key: string; label: string; match: (docType: string) => boolean }> = [
  { key: 'ALL', label: msg('All'), match: () => true },
  { key: 'PRESCRIPTION', label: msg('Prescriptions'), match: (dt) => dt === 'PRESCRIPTION' },
  { key: 'LAB_REPORT', label: msg('Lab reports'), match: (dt) => dt === 'LAB_REPORT' },
  { key: 'DISCHARGE', label: msg('Discharge'), match: (dt) => dt === 'DISCHARGE' || dt === 'DISCHARGE_SUMMARY' },
  { key: 'RADIOLOGY', label: msg('Radiology'), match: (dt) => dt === 'RADIOLOGY' },
  {
    key: 'OTHER',
    label: msg('Other'),
    match: (dt) => !['PRESCRIPTION', 'LAB_REPORT', 'DISCHARGE', 'DISCHARGE_SUMMARY', 'RADIOLOGY'].includes(dt),
  },
];

export const DocumentVault: React.FC<DocumentVaultProps> = ({ documents, onRefresh }) => {
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  // T10.34: search, type filter and delete
  const [docQuery, setDocQuery] = useState('');
  const [docType, setDocType] = useState('ALL');
  const visibleDocs = useMemo(() => {
    const q = docQuery.trim().toLowerCase();
    const typeFilter = TYPE_FILTERS.find((f) => f.key === docType) || TYPE_FILTERS[0];
    return documents.filter((d) => {
      if (!typeFilter.match(d.document_type)) return false;
      if (!q) return true;
      return [d.title, d.issuing_doctor_name, d.issuing_clinic_name, d.document_type, d.document_date]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [documents, docQuery, docType]);
  const navigate = useNavigate();
  const { members, activeId } = useActiveProfile();
  // Details asked before upload (design P13); empty means "read it from the document".
  const [upMember, setUpMember] = useState<string>(activeId || '');
  const [upType, setUpType] = useState<string>('');
  const [upDate, setUpDate] = useState('');
  const [upTitle, setUpTitle] = useState('');
  const [upSource, setUpSource] = useState('');
  const openUpload = () => {
    setFiles([]);
    setCombineFiles(true);
    setUpMember(activeId || '');
    setUpType('');
    setUpDate('');
    setUpTitle('');
    setUpSource('');
    setIsUploadOpen(true);
  };

  // Upload Form State (Multiple files support)
  const [files, setFiles] = useState<File[]>([]);
  const [combineFiles, setCombineFiles] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgressMsg, setUploadProgressMsg] = useState('');
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [isRetryingId, setIsRetryingId] = useState<string | null>(null);

  // Active documents undergoing background processing
  const activeProcessingDocs = useMemo(() => {
    return documents.filter(
      (d) =>
        d.processing_status === 'PENDING' ||
        d.processing_status === 'PROCESSING_OCR' ||
        d.processing_status === 'EXTRACTING_AI'
    );
  }, [documents]);

  // Auto-poll every 2.5s while any document is being processed in background
  React.useEffect(() => {
    if (activeProcessingDocs.length === 0) return;

    const intervalId = setInterval(() => {
      onRefresh();
    }, 2500);

    return () => clearInterval(intervalId);
  }, [activeProcessingDocs.length, onRefresh]);

  const handleFilesChosen = (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const array = Array.from(incoming);
    // Append new files without duplicates
    setFiles((prev) => {
      const existingNames = new Set(prev.map((f) => `${f.name}_${f.size}`));
      const newFiles = array.filter((f) => !existingNames.has(`${f.name}_${f.size}`));
      return [...prev, ...newFiles];
    });
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;

    setIsUploading(true);
    setUploadProgressMsg(
      files.length > 1
        ? combineFiles
          ? t('Uploading and merging {0} images into unified document...', files.length)
          : t('Uploading {0} documents...', files.length)
        : t('Uploading document to secure vault...')
    );

    const formData = new FormData();
    if (files.length === 1) {
      formData.append('file', files[0]);
    } else {
      files.forEach((f) => {
        formData.append('files', f);
      });
      formData.append('combine', combineFiles ? 'true' : 'false');
    }
    // '' files it under the account holder; a uuid under that family member.
    formData.append('family_member_id', upMember);
    if (upType) formData.append('document_type', upType);
    if (upDate) formData.append('document_date', upDate);
    if (upTitle.trim()) formData.append('title', upTitle.trim());
    if (upSource.trim()) formData.append('issuing_clinic_name', upSource.trim());

    try {
      await documentsApi.uploadDocument(formData);
      setIsUploadOpen(false);
      setFiles([]);
      setUploadNotice(
        files.length > 1 && combineFiles
          ? t('Document ({0} pages) uploaded! MediVault AI optical analysis is running in the background.', files.length)
          : t('Document uploaded! MediVault AI optical analysis is running in the background.')
      );
      setTimeout(() => setUploadNotice(null), 9000);
      onRefresh();
    } catch (err) {
      showError(getApiErrorMessage(err, t('Upload failed. Please check the file format and try again.')));
    } finally {
      setIsUploading(false);
      setUploadProgressMsg('');
    }
  };

  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const showError = (message: string) => {
    setErrorNotice(message);
    window.setTimeout(() => setErrorNotice((cur) => (cur === message ? null : cur)), 10000);
  };

  const handleRetry = async (docId: string) => {
    setIsRetryingId(docId);
    try {
      await documentsApi.retryDocument(docId);
      onRefresh();
    } catch (err) {
      showError(getApiErrorMessage(err, t('Could not restart processing. Please try again.')));
    } finally {
      setIsRetryingId(null);
    }
  };

  const getDocTypeBadge = (type: string) => {
    switch (type) {
      case 'PRESCRIPTION':
        return { label: t('Prescription (প্রেসক্রিপশন)'), color: 'bg-teal-50 text-teal-800 border-teal-200' };
      case 'LAB_REPORT':
        return { label: t('Lab Test Report (ল্যাব রিপোর্ট)'), color: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'DISCHARGE':
      case 'DISCHARGE_SUMMARY':
        return { label: t('Discharge Summary (ছাড়পত্র)'), color: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'RADIOLOGY':
        return { label: t('Radiology / X-Ray'), color: 'bg-purple-50 text-purple-800 border-purple-200' };
      default:
        return { label: t('Medical Record'), color: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-lg font-bold text-medivault-navy flex items-center space-x-2">
            <FileText className="w-5 h-5 text-medivault-primary" />
            <span>{t('Medical Vault & Records')}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('AI automatically classifies document type, extracts consultation dates, and structures medications & lab biomarkers.')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/patient/timeline"
          className="flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <CalendarRange className="w-4 h-4" />
          <span>{t('Medical timeline')}</span>
        </Link>
        <Link
          to="/patient/records/compare"
          className="flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <GitCompare className="w-4 h-4" />
          <span>{t('Compare reports')}</span>
        </Link>
        <button
          onClick={openUpload}
          className="flex items-center space-x-2 px-4 py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 transition shadow-sm"
        >
          <Upload className="w-4 h-4" />
          <span>{t('Upload Documents / Photos')}</span>
        </button>
        </div>
      </div>

      {/* Error toast: fixed so it stays visible above open modals */}
      {errorNotice && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-[60] p-3.5 bg-rose-50 border border-rose-300 rounded-xl shadow-lg flex items-start justify-between gap-2 text-xs text-rose-900 whitespace-pre-line"
        >
          <span className="font-semibold">{errorNotice}</span>
          <button type="button" onClick={() => setErrorNotice(null)} aria-label={t('Dismiss')} className="p-1 text-rose-600 hover:text-rose-800">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Upload Toast Banner */}
      {uploadNotice && (
        <div className="mb-4 p-3.5 bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-200 rounded-xl flex items-center justify-between text-xs text-teal-900 shadow-xs">
          <div className="flex items-center space-x-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-semibold">{uploadNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadNotice(null)}
            className="p-1 text-teal-600 hover:text-teal-800 rounded transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Live Background Processing Tracker */}
      {activeProcessingDocs.length > 0 && (
        <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-teal-50/80 via-sky-50/80 to-indigo-50/80 border border-teal-200/80 shadow-xs">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-3.5">
              <div className="w-10 h-10 rounded-xl bg-white border border-teal-200 flex items-center justify-center text-medivault-primary shadow-xs shrink-0">
                <RefreshCw className="w-5 h-5 animate-spin text-medivault-primary" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    {t('Background OCR & AI Processing ({0} document{1})', activeProcessingDocs.length, pl(activeProcessingDocs.length))}
                  </h4>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 mr-1 animate-pulse" />
                    {t('Live')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  {activeProcessingDocs.some((d) => d.processing_status === 'EXTRACTING_AI')
                    ? t('AI Clinical Engine: Extracting laboratory biomarkers, reference ranges & medications...')
                    : activeProcessingDocs.some((d) => d.processing_status === 'PROCESSING_OCR')
                    ? t('Optical Character Recognition (OCR): Scanning document pages and extracting text...')
                    : t('Queued in background. Preparing optical recognition engine...')}
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2 shrink-0">
              <span className="text-[11px] font-semibold text-teal-700 bg-white/90 border border-teal-200 px-3 py-1 rounded-xl shadow-xs flex items-center space-x-1.5">
                <Loader2 className="w-3 h-3 animate-spin text-teal-600" />
                <span>{t('Auto-refreshing')}</span>
              </span>
            </div>
          </div>

          {/* Processing Stages Progress Bar */}
          <div className="mt-3.5 pt-3 border-t border-teal-200/50 flex items-center justify-between text-[11px] font-medium text-slate-500">
            <div className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-slate-700 font-semibold">{t('1. Uploaded')}</span>
            </div>
            <div className="flex-1 mx-3 h-1.5 bg-teal-200/50 rounded-full overflow-hidden">
              <div
                className={`h-full bg-gradient-to-r from-teal-500 to-indigo-600 rounded-full transition-all duration-700 ${
                  activeProcessingDocs.some((d) => d.processing_status === 'EXTRACTING_AI')
                    ? 'w-4/5'
                    : 'w-2/5'
                }`}
              />
            </div>
            <div className="flex items-center space-x-1.5">
              {activeProcessingDocs.some((d) => d.processing_status === 'EXTRACTING_AI') ? (
                <>
                  <Bot className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
                  <span className="text-indigo-700 font-bold">{t('2. AI Entity Extraction')}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-teal-600 animate-spin" />
                  <span className="text-teal-700 font-bold">{t('2. OCR Scanning')}</span>
                </>
              )}
            </div>
            <div className="flex-1 mx-3 h-1.5 bg-slate-200 rounded-full" />
            <div className="flex items-center space-x-1.5 text-slate-400">
              <Check className="w-3.5 h-3.5" />
              <span>{t('3. Review & Verify')}</span>
            </div>
          </div>
        </div>
      )}

      {/* Search & type filter */}
      {documents.length > 0 && (
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <input
            type="search"
            value={docQuery}
            onChange={(e) => setDocQuery(e.target.value)}
            placeholder={t('Search title, doctor, clinic or date')}
            aria-label={t('Search records')}
            className="w-full sm:w-72 px-3 min-h-touch border border-slate-200 rounded-xl text-sm"
          />
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('Record type')}>
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={docType === f.key}
                onClick={() => setDocType(f.key)}
                className={`px-3 py-1.5 rounded-full border text-xs font-semibold ${
                  docType === f.key ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {t(f.label)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Document List */}
      <div className="space-y-3">
        {documents.length > 0 && visibleDocs.length === 0 && (
          <p className="text-sm text-slate-500 text-center py-8 border border-dashed border-slate-200 rounded-2xl">
            {t('No records match your search.')}
          </p>
        )}
        {documents.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
            <FileUp className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <p className="text-sm font-bold text-slate-700">{t('No medical documents uploaded yet')}</p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              {t('Upload any prescription, lab report, or hospital summary (single or multi-page photos). AI will automatically categorize it and extract the data.')}
            </p>
            <button
              onClick={openUpload}
              className="mt-4 inline-flex items-center space-x-1.5 px-4 py-2 bg-teal-50 text-medivault-primary border border-teal-200 rounded-xl text-xs font-bold hover:bg-teal-100 transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('Upload Documents')}</span>
            </button>
          </div>
        ) : (
          visibleDocs.map((doc) => {
            const badge = getDocTypeBadge(doc.document_type);
            const isConfirmed = doc.is_patient_confirmed || doc.user_confirmed;
            const isProcessing =
              doc.processing_status === 'PENDING' ||
              doc.processing_status === 'PROCESSING_OCR' ||
              doc.processing_status === 'EXTRACTING_AI';
            const isFailed = doc.processing_status === 'FAILED';
            const isCompleted = doc.processing_status === 'COMPLETED';

            const totalEntities =
              (doc.extracted_entities?.length || 0) ||
              ((doc.medication_count || 0) + (doc.lab_test_count || 0) + (doc.diagnosis_count || 0));

            return (
              <div
                key={doc.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border transition gap-3 ${
                  isProcessing
                    ? 'border-teal-200 bg-teal-50/20'
                    : isFailed
                    ? 'border-rose-200 bg-rose-50/20'
                    : !isConfirmed && isCompleted
                    ? 'border-emerald-200 bg-emerald-50/10 hover:bg-emerald-50/20 cursor-pointer'
                    : 'border-slate-100 hover:border-teal-200 hover:bg-slate-50/50 cursor-pointer'
                }`}
                onClick={() => navigate(`/patient/records/${doc.id}`)}
                role="link"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') navigate(`/patient/records/${doc.id}`);
                }}
                aria-label={t('Open {0}', doc.title || badge.label)}
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                      isProcessing
                        ? 'bg-sky-50 border-sky-200 text-sky-600'
                        : isFailed
                        ? 'bg-rose-50 border-rose-200 text-rose-600'
                        : !isConfirmed && isCompleted
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                        : 'bg-teal-50 border-teal-100 text-medivault-primary'
                    }`}
                  >
                    {isProcessing ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : isFailed ? (
                      <AlertTriangle className="w-5 h-5" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900">{doc.title || badge.label}</h4>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold ${badge.color}`}>
                        {badge.label}
                      </span>

                      {/* Real-time Status Badges */}
                      {doc.processing_status === 'PENDING' && (
                        <span className="flex items-center space-x-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-bold">
                          <Clock className="w-3 h-3 animate-pulse" />
                          <span>{t('Queued in Background')}</span>
                        </span>
                      )}
                      {doc.processing_status === 'PROCESSING_OCR' && (
                        <span className="flex items-center space-x-1 text-[11px] text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full font-bold">
                          <RefreshCw className="w-3 h-3 animate-spin text-sky-600" />
                          <span>{t('Scanning OCR...')}</span>
                        </span>
                      )}
                      {doc.processing_status === 'EXTRACTING_AI' && (
                        <span className="flex items-center space-x-1 text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full font-bold">
                          <Sparkles className="w-3 h-3 text-indigo-600 animate-pulse" />
                          <span>{t('AI Extracting Entities...')}</span>
                        </span>
                      )}
                      {isFailed && (
                        <span className="flex items-center space-x-1 text-[11px] text-rose-800 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{t('Processing Failed')}</span>
                        </span>
                      )}
                      {isCompleted && !isConfirmed && (
                        <span className="flex items-center space-x-1 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-full font-extrabold animate-pulse">
                          <Sparkles className="w-3 h-3 text-emerald-600" />
                          <span>{t('Ready to Verify')}</span>
                        </span>
                      )}
                      {isConfirmed && (
                        <span className="flex items-center space-x-0.5 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{t('User-confirmed')}</span>
                        </span>
                      )}

                      {totalEntities > 0 && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold border border-slate-200">
                          {t('{0} clinical item{1}', totalEntities, pl(totalEntities))}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1">
                      <span className="flex items-center space-x-1 font-medium text-slate-600">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{doc.document_date || t('Date pending AI extraction')}</span>
                      </span>
                      {doc.issuing_doctor_name && (
                        <>
                          <span>•</span>
                          <span className="flex items-center space-x-1 text-slate-600 font-medium">
                            <Stethoscope className="w-3.5 h-3.5 text-teal-600" />
                            <span>{doc.issuing_doctor_name}</span>
                          </span>
                        </>
                      )}
                      {doc.issuing_clinic_name && (
                        <>
                          <span>•</span>
                          <span className="flex items-center space-x-1 text-slate-500">
                            <Building className="w-3.5 h-3.5 text-slate-400" />
                            <span>{doc.issuing_clinic_name}</span>
                          </span>
                        </>
                      )}
                      {isFailed && doc.error_message && (
                        <span className="basis-full text-rose-600 font-medium break-words">{doc.error_message}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0 self-end sm:self-center">
                  {isProcessing ? (
                    <div className="px-3.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-bold flex items-center space-x-1.5 shadow-2xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                      <span>{t('Processing in background...')}</span>
                    </div>
                  ) : isFailed ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRetry(doc.id);
                      }}
                      disabled={isRetryingId === doc.id}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition flex items-center space-x-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRetryingId === doc.id ? 'animate-spin' : ''}`} />
                      <span>{isRetryingId === doc.id ? t('Retrying...') : t('Retry Processing')}</span>
                    </button>
                  ) : isCompleted && !isConfirmed ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/patient/records/${doc.id}`);
                      }}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-bold transition shadow-sm flex items-center space-x-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200" />
                      <span>{t('Verify Data ({0})', totalEntities)}</span>
                      <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
                    </button>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/patient/records/${doc.id}`);
                      }}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-white hover:border-slate-300 transition flex items-center space-x-1"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      <span>{t('Review & Edit')}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Multi-File AI Upload Modal */}
      <Modal isOpen={isUploadOpen} onClose={() => !isUploading && setIsUploadOpen(false)} title={t('Upload Medical Documents / Camera Photos')} maxWidth="lg">
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="p-3.5 bg-gradient-to-r from-teal-50 to-blue-50 border border-teal-100 rounded-xl flex items-start space-x-3 text-xs text-slate-700">
            <Sparkles className="w-5 h-5 text-medivault-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-medivault-navy">{t('Automated Multi-File AI Optical Analysis')}</p>
              <p className="text-slate-500 mt-0.5">
                {t('Upload single photos or select multiple image files at once (e.g. multi-page prescriptions or lab reports). MediVault AI automatically cleans, OCRs, classifies, and structures all pages.')}
              </p>
            </div>
          </div>

          {/* Drag & Drop File Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFilesChosen(e.dataTransfer.files);
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition ${
              isDragging
                ? 'border-medivault-primary bg-teal-50/50'
                : files.length > 0
                ? 'border-teal-400 bg-teal-50/20'
                : 'border-slate-300 hover:border-teal-400 bg-slate-50/50'
            }`}
            onClick={() => document.getElementById('multi-file-upload-input')?.click()}
          >
            <input
              id="multi-file-upload-input"
              type="file"
              multiple
              accept="image/*,application/pdf,.heic,.heif"
              className="hidden"
              onChange={(e) => handleFilesChosen(e.target.files)}
            />

            <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-medivault-primary shadow-sm mb-3">
              {files.length > 0 ? <Files className="w-6 h-6 text-teal-600" /> : <FileUp className="w-6 h-6" />}
            </div>

            <div>
              <p className="text-sm font-bold text-slate-800">
                {t('Click to browse or drag & drop files here')}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {t('Select one or multiple images (HEIC, JPEG, PNG, WebP) or PDFs (up to 10MB each)')}
              </p>
            </div>
          </div>

          {/* Selected Files List */}
          {files.length > 0 && (
            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>{t('Selected Files ({0})', files.length)}</span>
                <button
                  type="button"
                  onClick={() => document.getElementById('multi-file-upload-input')?.click()}
                  className="text-medivault-primary hover:underline flex items-center space-x-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('Add more files')}</span>
                </button>
              </div>

              <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
                {files.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    className="flex items-center justify-between p-2.5 bg-white rounded-lg border border-slate-200 text-xs"
                  >
                    <div className="flex items-center space-x-2.5 truncate">
                      <FileImage className="w-4 h-4 text-teal-600 shrink-0" />
                      <span className="font-semibold text-slate-800 truncate">{f.name}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {t('({0} MB)', (f.size / (1024 * 1024)).toFixed(2))}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(idx);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-500 rounded transition shrink-0 ml-2"
                      title={t('Remove file')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Multi-page Merge vs Separate Option */}
              {files.length > 1 && (
                <div className="pt-3 border-t border-slate-200 text-xs space-y-2">
                  <span className="font-bold text-slate-700 block">{t('Upload Mode:')}</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label
                      className={`p-3 rounded-xl border cursor-pointer flex items-start space-x-2.5 transition ${
                        combineFiles
                          ? 'border-medivault-primary bg-teal-50/50 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="combine_mode"
                        checked={combineFiles}
                        onChange={() => setCombineFiles(true)}
                        className="mt-0.5 text-medivault-primary"
                      />
                      <div>
                        <div className="flex items-center space-x-1">
                          <Layers className="w-3.5 h-3.5 text-teal-600" />
                          <span>{t('Merge into 1 Document')}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-normal">
                          {t('For multi-page prescriptions or multi-page lab reports. OCR will extract everything together.')}
                        </p>
                      </div>
                    </label>

                    <label
                      className={`p-3 rounded-xl border cursor-pointer flex items-start space-x-2.5 transition ${
                        !combineFiles
                          ? 'border-medivault-primary bg-teal-50/50 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="combine_mode"
                        checked={!combineFiles}
                        onChange={() => setCombineFiles(false)}
                        className="mt-0.5 text-medivault-primary"
                      />
                      <div>
                        <div className="flex items-center space-x-1">
                          <Files className="w-3.5 h-3.5 text-indigo-600" />
                          <span>{t('Upload as Separate Records')}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-normal">
                          {t('Upload each file as an individual document (e.g. different visits or dates).')}
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl border border-slate-200">
            <legend className="px-1 text-xs font-bold text-slate-700">{t('Record details')}</legend>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Whose record')}</span>
              <select value={upMember} onChange={(e) => setUpMember(e.target.value)} className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-sm bg-white">
                <option value="">{t('Me')}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({relationshipLabel(m.relationship)})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Record type')}</span>
              <select value={upType} onChange={(e) => setUpType(e.target.value)} className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-sm bg-white">
                <option value="">{t('Not sure — let MediVault detect it')}</option>
                {DOC_TYPES.map((dt) => (
                  <option key={dt.value} value={dt.value}>{t(dt.label)}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Date on the document (optional)')}</span>
              <input
                type="date"
                value={upDate}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setUpDate(e.target.value)}
                className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-sm bg-white"
              />
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Clinic, hospital or lab (optional)')}</span>
              <input
                value={upSource}
                onChange={(e) => setUpSource(e.target.value)}
                placeholder={t('e.g. Shapla Care Clinic')}
                className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-sm bg-white"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-caption text-slate-600">{t('Title (optional)')}</span>
              <input
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder={t('e.g. Lipid profile report')}
                className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-sm bg-white"
              />
            </label>
            <p className="sm:col-span-2 text-caption text-slate-500">
              {t('Anything you leave empty is read from the document. What you enter here is kept — the AI does not overwrite it.{0}', files.length > 1 && !combineFiles ? t(' These details apply to every file.') : '')}
            </p>
          </fieldset>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                setIsUploadOpen(false);
                setFiles([]);
              }}
              className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={isUploading || files.length === 0}
              className="px-5 py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 disabled:opacity-50 flex items-center space-x-2 shadow-sm transition"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>
                {isUploading
                  ? uploadProgressMsg || t('Uploading...')
                  : files.length > 1
                  ? combineFiles
                    ? t('Merge & Upload ({0} Pages)', files.length)
                    : t('Upload {0} Documents', files.length)
                  : t('Upload & Auto-Classify')}
              </span>
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};
