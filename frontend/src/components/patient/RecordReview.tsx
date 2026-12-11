import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { documentsApi, DocumentEntity, MedicalDocument } from '../../api/documents';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DocumentPreview } from './DocumentPreview';
import { getApiErrorMessage } from '../../utils/apiError';
import { DOC_TYPES, ENTITY_GROUPS, entityType, isLowConfidence, confidenceOf } from './recordUtils';
import { t, pl } from '../../i18n';

interface Meta {
  title: string;
  document_type: MedicalDocument['document_type'];
  document_date: string;
  issuing_doctor_name: string;
  issuing_clinic_name: string;
}

type Row = DocumentEntity & { _key: string };

let keySeq = 0;
const toRows = (doc: MedicalDocument): Row[] =>
  (doc.extracted_entities || []).map((e) => ({ ...e, entity_type: entityType(e), _key: e.id || `n${keySeq++}` }));

const metaOf = (doc: MedicalDocument): Meta => ({
  title: doc.title || '',
  document_type: doc.document_type === 'DISCHARGE_SUMMARY' ? 'DISCHARGE' : doc.document_type || 'OTHER',
  document_date: doc.document_date || '',
  issuing_doctor_name: doc.issuing_doctor_name || '',
  issuing_clinic_name: doc.issuing_clinic_name || '',
});

const comparable = (m: Meta, rows: Row[]) =>
  JSON.stringify([
    m,
    rows.map((r) => [r.id || '', r.entity_type, r.entity_name || '', r.entity_value || '', r.unit || '', r.reference_range || '', Boolean(r.is_abnormal)]),
  ]);

const inputCls = 'w-full px-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white focus:outline-none focus:ring-2 focus:ring-teal-500';

/**
 * Original-vs-extraction review (design P16–P16d): the original stays on screen while the patient
 * checks and corrects each extracted field. Low-confidence fields are flagged. Leaving with unsaved
 * changes asks first (P16c). Saving marks the fields as checked by the patient — not clinically verified.
 */
export const RecordReview: React.FC<{ doc: MedicalDocument; onCancel: () => void; onSaved: (doc: MedicalDocument) => void }> = ({
  doc,
  onCancel,
  onSaved,
}) => {
  const navigate = useNavigate();
  const [meta, setMeta] = useState<Meta>(() => metaOf(doc));
  const [rows, setRows] = useState<Row[]>(() => toRows(doc));
  const [initial] = useState(() => comparable(metaOf(doc), toRows(doc)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaveTo, setLeaveTo] = useState<null | { kind: 'cancel' } | { kind: 'href'; href: string }>(null);
  const [showText, setShowText] = useState(false);

  const dirty = comparable(meta, rows) !== initial;
  const lowCount = rows.filter((r) => isLowConfidence(r, doc)).length;

  // Unsaved-changes guard: browser reload/close, and in-app links outside this form.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download') || e.ctrlKey || e.metaKey) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo({ kind: 'href', href: url.pathname + url.search });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  const setRow = (key: string, patch: Partial<DocumentEntity>) =>
    setRows((prev) => prev.map((r) => (r._key === key ? { ...r, ...patch } : r)));

  const addRow = (type: string) =>
    setRows((prev) => [...prev, { _key: `n${keySeq++}`, entity_type: type, entity_name: '', entity_value: '', unit: '', reference_range: '', is_abnormal: false }]);

  const grouped = useMemo(
    () =>
      ENTITY_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.entity_type === g.type) })).concat(
        rows.some((r) => !ENTITY_GROUPS.some((g) => g.type === r.entity_type))
          ? [{ type: 'OTHER', label: t('Other findings'), add: '', rows: rows.filter((r) => !ENTITY_GROUPS.some((g) => g.type === r.entity_type)) }]
          : [],
      ),
    [rows],
  );

  const emptyNames = rows.filter((r) => !(r.entity_name || '').trim()).length;

  const save = async () => {
    if (emptyNames) {
      setError(t('Every item needs a name. Remove empty items or fill them in.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await documentsApi.reviewDocument(doc.id, {
        title: meta.title.trim(),
        document_type: meta.document_type,
        document_date: meta.document_date || null,
        issuing_doctor_name: meta.issuing_doctor_name.trim(),
        issuing_clinic_name: meta.issuing_clinic_name.trim(),
        entities: rows.map((r) => ({
          id: r.id || undefined,
          entity_type: r.entity_type || 'MEDICATION',
          entity_name: (r.entity_name || '').trim(),
          entity_value: r.entity_value || '',
          unit: r.unit || '',
          reference_range: r.reference_range || '',
          is_abnormal: Boolean(r.is_abnormal),
          raw_snippet: r.raw_snippet || '',
        })),
      });
      onSaved(updated);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your changes could not be saved. Nothing was changed.')));
    } finally {
      setSaving(false);
    }
  };

  const requestCancel = () => (dirty ? setLeaveTo({ kind: 'cancel' }) : onCancel());

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      {/* Original, kept in view while reviewing */}
      <section className="bg-white rounded-card border border-slate-200 p-4 space-y-3 lg:sticky lg:top-36" aria-label={t('Original document')}>
        <h2 className="text-card-title text-slate-900">{t('Original document')}</h2>
        <p className="text-caption text-slate-500">{t('The original is never changed. Check each field against it.')}</p>
        <DocumentPreview fileUrl={doc.file_url} title={doc.title || 'record'} />
        {(doc.raw_ocr_text || doc.ocr_raw_text) && (
          <div>
            <button type="button" onClick={() => setShowText((v) => !v)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
              {showText ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} {t('Text read from the page')}
            </button>
            {showText && (
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap text-caption text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
                {doc.raw_ocr_text || doc.ocr_raw_text}
              </pre>
            )}
          </div>
        )}
      </section>

      {/* Extraction to check */}
      <section className="space-y-4" aria-label={t('Extracted details')}>
        <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-secondary text-amber-900 space-y-1">
          <p className="font-semibold">{t('AI-extracted · not yet reviewed')}</p>
          <p>
            {t('Compare with the original and correct anything that is wrong. Leave a field empty if the document does not say it — do not guess. Saving marks these details as checked by you; it does not make a result clinically verified.')}
          </p>
          {lowCount > 0 && <p className="font-semibold">{t('{0} field{1} with low confidence — check these first.', lowCount, pl(lowCount))}</p>}
        </div>

        <div className="bg-white rounded-card border border-slate-200 p-4 space-y-3">
          <h2 className="text-card-title text-slate-900">{t('Record information')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="sm:col-span-2 block">
              <span className="text-caption text-slate-600">{t('Title')}</span>
              <input className={inputCls} value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Record type')}</span>
              <select className={inputCls} value={meta.document_type} onChange={(e) => setMeta({ ...meta, document_type: e.target.value as Meta['document_type'] })}>
                {DOC_TYPES.map((dt) => (
                  <option key={dt.value} value={dt.value}>{t(dt.label)}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Date on the document')}</span>
              <input
                type="date"
                className={inputCls}
                value={meta.document_date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setMeta({ ...meta, document_date: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Doctor')}</span>
              <input className={inputCls} value={meta.issuing_doctor_name} onChange={(e) => setMeta({ ...meta, issuing_doctor_name: e.target.value })} placeholder={t('Not stated')} />
            </label>
            <label className="block">
              <span className="text-caption text-slate-600">{t('Clinic, hospital or lab')}</span>
              <input className={inputCls} value={meta.issuing_clinic_name} onChange={(e) => setMeta({ ...meta, issuing_clinic_name: e.target.value })} placeholder={t('Not stated')} />
            </label>
          </div>
        </div>

        {grouped.map((g) => (
          <div key={g.type} className="bg-white rounded-card border border-slate-200 p-4 space-y-3">
            <h2 className="text-card-title text-slate-900">
              {t(g.label)} <span className="text-caption text-slate-500 font-normal">({g.rows.length})</span>
            </h2>
            {g.rows.length === 0 && <p className="text-secondary text-slate-500">{t('None found in this document.')}</p>}
            {g.rows.map((r, i) => {
              const low = isLowConfidence(r, doc);
              const conf = confidenceOf(r);
              const isLab = r.entity_type === 'LAB_TEST';
              return (
                <fieldset key={r._key} className={`rounded-xl border p-3 space-y-2 ${low ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200'}`}>
                  <legend className="sr-only">{t('{0} item {1}', t(g.label), i + 1)}</legend>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-caption text-slate-600">
                      {low ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
                          <AlertTriangle className="w-4 h-4" /> {t('Low confidence{0} — check against the original', conf !== null ? ` · ${Math.round(conf * 100)}%` : '')}
                        </span>
                      ) : r.id ? (
                        conf !== null && r.provenance === 'OCR_EXTRACTED' ? t('AI confidence {0}%', Math.round(conf * 100)) : ''
                      ) : (
                        t('Added by you')
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((x) => x._key !== r._key))}
                      className="inline-flex items-center gap-1 px-2 min-h-touch rounded-lg text-label text-rose-700 hover:bg-rose-50"
                      aria-label={t('Remove {0}', r.entity_name || 'item')}
                    >
                      <Trash2 className="w-4 h-4" /> {t('Remove')}
                    </button>
                  </div>
                  {r.raw_snippet && <p className="text-caption text-slate-500">{t('From the page: “{0}”', r.raw_snippet)}</p>}
                  <div className={`grid gap-2 ${isLab ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
                    <label className={isLab ? 'col-span-2 sm:col-span-4 block' : 'block'}>
                      <span className="text-caption text-slate-600">{isLab ? t('Test') : t('Name')}</span>
                      <input className={inputCls} value={r.entity_name || ''} onChange={(e) => setRow(r._key, { entity_name: e.target.value })} />
                    </label>
                    <label className={isLab ? 'block' : 'block'}>
                      <span className="text-caption text-slate-600">{isLab ? t('Result') : r.entity_type === 'MEDICATION' ? t('Strength & dose') : t('Details')}</span>
                      <input className={inputCls} value={r.entity_value || ''} onChange={(e) => setRow(r._key, { entity_value: e.target.value })} />
                    </label>
                    {isLab && (
                      <>
                        <label className="block">
                          <span className="text-caption text-slate-600">{t('Unit')}</span>
                          <input className={inputCls} value={r.unit || ''} onChange={(e) => setRow(r._key, { unit: e.target.value })} placeholder={t('Not stated')} />
                        </label>
                        <label className="col-span-2 block">
                          <span className="text-caption text-slate-600">{t('Reference range')}</span>
                          <input
                            className={inputCls}
                            value={r.reference_range || ''}
                            onChange={(e) => setRow(r._key, { reference_range: e.target.value })}
                            placeholder={t('Not provided by source')}
                          />
                        </label>
                        <label className="col-span-2 sm:col-span-4 flex items-center gap-2 text-secondary text-slate-700">
                          <input type="checkbox" className="w-5 h-5 accent-teal-700" checked={Boolean(r.is_abnormal)} onChange={(e) => setRow(r._key, { is_abnormal: e.target.checked })} />
                          {t('The document marks this result as outside the range')}
                        </label>
                      </>
                    )}
                  </div>
                </fieldset>
              );
            })}
            {g.add && (
              <button type="button" onClick={() => addRow(g.type)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                <Plus className="w-4 h-4" /> {t(g.add)}
              </button>
            )}
          </div>
        ))}

        {error && <p className="text-secondary text-rose-700" role="alert">{error}</p>}
        <div className="sticky bottom-0 z-10 bg-medivault-background py-3 flex flex-wrap gap-2 justify-end border-t border-slate-200 shadow-[0_-6px_12px_-8px_rgba(0,0,0,0.15)]">
          {dirty && <span className="mr-auto self-center text-caption text-amber-800">{t('Unsaved changes')}</span>}
          <button type="button" onClick={requestCancel} disabled={saving} className="px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-700 hover:bg-slate-50">
            {t('Cancel')}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
          >
            {saving ? t('Saving…') : t('Confirm & save')}
          </button>
        </div>
      </section>

      <ConfirmDialog
        isOpen={!!leaveTo}
        title={t('Leave without saving?')}
        confirmLabel={t('Discard changes')}
        cancelLabel={t('Keep reviewing')}
        tone="danger"
        onCancel={() => setLeaveTo(null)}
        onConfirm={() => {
          const target = leaveTo;
          setLeaveTo(null);
          if (target?.kind === 'href') navigate(target.href);
          else onCancel();
        }}
      >
        <p>{t('Your corrections to this record have not been saved. The original document is not affected either way.')}</p>
      </ConfirmDialog>
    </div>
  );
};
