import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowDown, ArrowUp, Minus, CheckCircle2, Circle, AlertTriangle, Info } from 'lucide-react';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { getApiErrorMessage } from '../../utils/apiError';
import { isConfirmed, fmtDate, dateSourceNote } from '../../components/patient/recordUtils';
import { byDocumentDate, compareReports, CompareRow, isComparable, labTests, LabValue, signed } from '../../components/patient/reportCompare';
import { t, pl, msg } from '../../i18n';

const valueText = (v: LabValue) => (v.unit ? `${v.text} ${v.unit}` : v.text || '—');

const DIRECTION: Record<NonNullable<CompareRow['direction']>, { label: string; Icon: React.FC<{ className?: string }> }> = {
  higher: { label: msg('Higher'), Icon: ArrowUp },
  lower: { label: msg('Lower'), Icon: ArrowDown },
  same: { label: msg('No change'), Icon: Minus },
};

/**
 * Compare two lab reports (T10.101, design P19a): the same tests side by side with value, unit,
 * reference range, and the change between them. Units are never converted, and nothing here says
 * whether a change is good or bad (rules in components/patient/reportCompare.ts).
 */
export const PatientReportComparePage: React.FC = () => {
  const { activeId, activeMember } = useActiveProfile();
  const [params, setParams] = useSearchParams();
  const [docs, setDocs] = useState<MedicalDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    setDocs(null);
    try {
      setDocs(await documentsApi.getTimeline());
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your records could not be loaded.')));
    }
  };

  useEffect(() => {
    load();
  }, [activeId]);

  // Newest first, like the records list.
  const eligible = useMemo(() => (docs || []).filter(isComparable).sort((a, b) => byDocumentDate(b, a)), [docs]);

  // Chosen reports live in the address (?a=&b=) so a record page can link here with one already picked.
  const chosen = useMemo(() => {
    const ids = [params.get('a'), params.get('b')].filter((id): id is string => !!id && eligible.some((d) => d.id === id));
    const unique = [...new Set(ids)];
    if (unique.length === 0 && !params.has('a')) return eligible.slice(0, 2).map((d) => d.id);
    return unique;
  }, [params, eligible]);

  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-2);
    const p = new URLSearchParams();
    p.set('a', next[0] ?? '');
    if (next[1]) p.set('b', next[1]);
    setParams(p, { replace: true });
  };

  const pair = useMemo(() => {
    if (chosen.length !== 2) return null;
    const [x, y] = chosen.map((id) => eligible.find((d) => d.id === id) as MedicalDocument).sort(byDocumentDate);
    return { older: x, newer: y, result: compareReports(x, y) };
  }, [chosen, eligible]);

  const whose = activeMember ? t("{0}'s", activeMember.full_name) : t('Your');

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <Link to="/patient/timeline" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('Medical timeline')}
      </Link>
      <header>
        <h1 className="text-page-title text-slate-900">{t('Compare reports')}</h1>
        <p className="text-secondary text-slate-600">
          {t('{0} lab reports with test results. Choose two to see the same tests side by side.', whose)}
        </p>
      </header>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : docs === null ? (
        <LoadingBlock label={t('Loading your records…')} />
      ) : eligible.length < 2 ? (
        <EmptyState
          title={t('Two lab reports are needed')}
          description={
            eligible.length === 1
              ? t('Only one report with test results so far. Upload another lab report to compare them.')
              : t('Upload lab reports and, once MediVault has read the test results, you can compare them here.')
          }
          action={
            <Link to="/patient/records" className="inline-flex items-center px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label">
              {t('Go to records')}
            </Link>
          }
        />
      ) : (
        <>
          <section aria-labelledby="pick-title" className="space-y-2">
            <h2 id="pick-title" className="text-card-title text-slate-900">
              {t('Reports')} <span className="text-secondary text-slate-500">· {t('{0} of 2 chosen', chosen.length)}</span>
            </h2>
            <ul className="grid sm:grid-cols-2 gap-2">
              {eligible.map((d) => {
                const on = chosen.includes(d.id);
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(d.id)}
                      className={`w-full text-left p-4 rounded-card border bg-white flex gap-3 ${on ? 'border-medivault-primary ring-1 ring-medivault-primary' : 'border-slate-200 hover:bg-slate-50'}`}
                    >
                      {on ? <CheckCircle2 className="w-5 h-5 text-medivault-primary shrink-0" /> : <Circle className="w-5 h-5 text-slate-400 shrink-0" />}
                      <span className="min-w-0">
                        <span className="block text-label text-slate-900">{d.title || t('Lab report')}</span>
                        <span className="block text-secondary text-slate-600">
                          {[fmtDate(d.document_date), d.issuing_clinic_name].filter(Boolean).join(' · ')}
                        </span>
                        <span className="block text-secondary text-slate-500">
                          {dateSourceNote(d)} · {t('{0} test{1}', labTests(d).length, pl(labTests(d).length))}
                        </span>
                        <span className={`block text-secondary ${isConfirmed(d) ? 'text-emerald-700' : 'text-amber-800'}`}>
                          {isConfirmed(d) ? t('Checked by you') : t('Not checked yet')}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {!pair ? (
            <p className="text-secondary text-slate-600">{t('Choose one more report to compare.')}</p>
          ) : (
            <Results older={pair.older} newer={pair.newer} result={pair.result} />
          )}
        </>
      )}
    </main>
  );
};

const Results: React.FC<{ older: MedicalDocument; newer: MedicalDocument; result: ReturnType<typeof compareReports> }> = ({ older, newer, result }) => {
  const oldDate = fmtDate(older.document_date);
  const newDate = fmtDate(newer.document_date);
  const sameDay = older.document_date === newer.document_date;
  const unchecked = !isConfirmed(older) || !isConfirmed(newer);

  return (
    <section aria-labelledby="same-tests" className="space-y-3">
      <h2 id="same-tests" className="text-card-title text-slate-900">
        {t('Same tests in both reports')} <span className="text-secondary text-slate-500">· {result.rows.length}</span>
      </h2>
      <p className="text-secondary text-slate-600">{t('{0} compared with {1}. The change is the later value minus the earlier one.', newDate, oldDate)}</p>

      {sameDay && (
        <p className="text-secondary text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">
          {t('Both reports have the same date. Check the dates on the originals if this looks wrong.')}
        </p>
      )}
      {unchecked && (
        <p className="flex gap-2 text-secondary text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('One or both reports have not been checked by you yet. Values are as MediVault read them; open the report to check them against the original.')}</span>
        </p>
      )}

      {result.rows.length === 0 ? (
        <EmptyState title={t('No tests in common')} description={t('These two reports do not share any test by name. The tests in each are listed below.')} />
      ) : (
        <ul className="space-y-3">
          {result.rows.map((r) => (
            <li key={r.key} className="bg-white rounded-card border border-slate-200 p-4 space-y-2" aria-label={r.name}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-label text-slate-900">{r.name}</h3>
                {r.direction && (() => {
                  const { label, Icon } = DIRECTION[r.direction];
                  return (
                    <span className="inline-flex items-center gap-1 text-secondary text-slate-700">
                      <Icon className="w-4 h-4" aria-hidden="true" /> {t(label)}
                    </span>
                  );
                })()}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-secondary">
                <ValueRow label={oldDate} value={r.older} showRange={r.rangesDiffer} />
                <ValueRow label={newDate} value={r.newer} showRange={r.rangesDiffer} />
                <dt className="text-slate-600">{t('Change')}</dt>
                <dd className="text-right text-slate-900 font-semibold">
                  {r.difference !== null ? `${signed(r.difference, r.decimals)}${r.newer.unit ? ` ${r.newer.unit}` : ''}` : '—'}
                </dd>
                <dt className="text-slate-600">{t('Reference ranges')}</dt>
                <dd className="text-right text-slate-900">
                  {!r.older.range && !r.newer.range
                    ? t('Not provided by source')
                    : r.rangesDiffer
                      ? t('Different, shown with each value')
                      : r.newer.range || r.older.range}
                </dd>
              </dl>
              {r.status === 'units-differ' && (
                <Note>{t('The units differ ({0} and {1}), so no change is shown. MediVault does not convert units.', r.older.unit || t('none given'), r.newer.unit || t('none given'))}</Note>
              )}
              {r.status === 'not-a-number' && <Note>{t('At least one value is not a plain number, so no change is shown.')}</Note>}
              {r.rangesDiffer && <Note>{t('The reference ranges differ, so the labs may use different methods. Compare each value with its own range.')}</Note>}
            </li>
          ))}
        </ul>
      )}

      {(result.onlyOlder.length > 0 || result.onlyNewer.length > 0) && (
        <div className="bg-white rounded-card border border-slate-200 p-4 space-y-1 text-secondary text-slate-700">
          <h3 className="text-label text-slate-900">{t('Tests in only one report')}</h3>
          {result.onlyOlder.length > 0 && <p>{t('Only in the {0} report: {1}', oldDate, result.onlyOlder.map((v) => v.name).join(', '))}</p>}
          {result.onlyNewer.length > 0 && <p>{t('Only in the {0} report: {1}', newDate, result.onlyNewer.map((v) => v.name).join(', '))}</p>}
          <p className="text-slate-500">{t('A test named differently in each report also appears here.')}</p>
        </div>
      )}

      <p className="text-secondary text-slate-500">
        {t('This puts the numbers side by side. It is not a medical assessment: ask your doctor what a change means for you.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {[older, newer].map((d) => (
          <Link key={d.id} to={`/patient/records/${d.id}`} className="inline-flex items-center px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-800 hover:bg-slate-50">
            {t('Open the {0} report', fmtDate(d.document_date))}
          </Link>
        ))}
      </div>
    </section>
  );
};

const ValueRow: React.FC<{ label: string; value: LabValue; showRange: boolean }> = ({ label, value, showRange }) => (
  <>
    <dt className="text-slate-600">{label}</dt>
    <dd className="text-right text-slate-900">
      {valueText(value)}
      {showRange && value.range && <span className="block text-slate-500">{t('range {0}', value.range)}</span>}
      {value.abnormal && <span className="block text-amber-800">{t('outside range (per report)')}</span>}
    </dd>
  </>
);

const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex gap-2 text-secondary text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-2">
    <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
    <span>{children}</span>
  </p>
);
