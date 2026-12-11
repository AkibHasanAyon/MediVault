import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Eye, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import { sharingApi, ShareRecord } from '../../api/sharing';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, msg, dateLocale } from '../../i18n';

const when = (iso: string) =>
  new Date(iso).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS: Record<ShareRecord['status'], { label: string; cls: string }> = {
  ACTIVE: { label: msg('Active'), cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  EXPIRED: { label: msg('Ended'), cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  REVOKED: { label: msg('Revoked by you'), cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};

const scopeLines = (s: ShareRecord): string[] => {
  const out: string[] = [];
  const sc = s.permitted_scope || ({} as ShareRecord['permitted_scope']);
  if (sc.all_documents) out.push(t('All records'));
  else if (s.shared_documents.length) out.push(t('Records: {0}', s.shared_documents.map((d) => d.title).join(', ')));
  else if (sc.specific_document_ids?.length) out.push(t('{0} record(s) (since deleted)', sc.specific_document_ids.length));
  if (sc.vitals_90d) out.push(t('90-day readings and alerts'));
  if (sc.active_medications) out.push(t('Medicine list'));
  return out.length ? out : ['Nothing'];
};

/** Sharing history (Designs P33–P33f): every pass, what it covered, and who opened what, when. */
export const PatientSharingPage: React.FC = () => {
  const { showToast } = useToast();
  const [shares, setShares] = useState<ShareRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [revoking, setRevoking] = useState<ShareRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setShares(await sharingApi.listShares());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your sharing history could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    try {
      await sharingApi.revokeQR(revoking.id);
      showToast(t('Access revoked. The doctor can no longer open your records with that pass.'));
      setRevoking(null);
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Revoking failed. Please try again.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const active = (shares || []).filter((s) => s.status === 'ACTIVE');
  const past = (shares || []).filter((s) => s.status !== 'ACTIVE');

  const Item: React.FC<{ s: ShareRecord }> = ({ s }) => {
    const views = s.audit_logs || [];
    const expanded = open[s.id] ?? s.status === 'ACTIVE';
    return (
      <li className="bg-white rounded-card border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-body font-semibold text-slate-900">
              {s.doctor_name ? s.doctor_name : t('Not opened by a doctor')}
              {s.doctor_bmdc ? <span className="text-caption font-normal text-slate-500"> {t('· BM&DC {0}', s.doctor_bmdc)}</span> : null}
            </p>
            <p className="text-caption text-slate-500 flex items-center gap-1">
              <Clock className="w-3 h-3" /> {t('Created {0} · {1}', when(s.created_at), s.status === 'ACTIVE' ? t('ends {0}', when(s.expires_at)) : s.status === 'REVOKED' && s.revoked_at ? t('revoked {0}', when(s.revoked_at)) : t('ended {0}', when(s.expires_at)))}
            </p>
            {s.family_member_name && <p className="text-caption text-amber-900">{t('For {0}', s.family_member_name)}</p>}
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-caption font-semibold px-2 py-0.5 rounded-full border ${STATUS[s.status].cls}`}>{t(STATUS[s.status].label)}</span>
            {s.status === 'ACTIVE' && (
              <button onClick={() => setRevoking(s)} className="px-3 min-h-touch rounded-xl border border-rose-200 text-rose-700 text-label hover:bg-rose-50">
                {t('Revoke')}
              </button>
            )}
          </div>
        </div>
        <p className="text-secondary text-slate-700">
          <span className="text-slate-500">{t('Shared:')} </span>
          {scopeLines(s).join(' · ')}
        </p>
        <button
          type="button"
          onClick={() => setOpen((o) => ({ ...o, [s.id]: !expanded }))}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline"
        >
          <Eye className="w-4 h-4" /> {views.length ? t('Viewed {0} time{1}', views.length, pl(views.length)) : t('Not viewed')}
          {views.length > 0 && (expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />)}
        </button>
        {expanded && views.length > 0 && (
          <ol className="border-l-2 border-slate-200 ml-2 pl-4 space-y-2">
            {[...views]
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map((v) => (
                <li key={v.id} className="text-secondary">
                  <span className="block text-slate-900">
                    {when(v.created_at)} · {v.doctor_name} — {v.action_summary}
                  </span>
                  {v.accessed_documents.length > 0 && (
                    <span className="block text-caption text-slate-600">
                      {t('Opened:')}{' '}
                      {v.accessed_documents.map((d, i) => (
                        <React.Fragment key={d.id}>
                          {i > 0 && ', '}
                          <Link to={`/patient/records/${d.id}`} className="text-medivault-primaryDark hover:underline">
                            {d.title}
                          </Link>
                        </React.Fragment>
                      ))}
                    </span>
                  )}
                </li>
              ))}
          </ol>
        )}
      </li>
    );
  };

  return (
    <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <Link to="/patient/more" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('More')}
      </Link>
      <header>
        <h1 className="text-page-title text-slate-900 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-medivault-primary" /> {t('Sharing history')}
        </h1>
        <p className="text-secondary text-slate-600">{t('Every QR pass you created, what it covered, and each time a doctor opened your records.')}</p>
      </header>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : shares === null ? (
        <LoadingBlock label={t('Loading sharing history…')} />
      ) : shares.length === 0 ? (
        <EmptyState title={t('You have not shared anything yet')} description={t('Create a QR pass from Home when you visit a doctor.')} />
      ) : (
        <>
          <section aria-labelledby="active-h" className="space-y-2">
            <h2 id="active-h" className="text-section text-slate-900">{t('Active now ({0})', active.length)}</h2>
            {active.length === 0 ? (
              <p className="text-secondary text-slate-500">{t('No doctor can open your records right now.')}</p>
            ) : (
              <ul className="space-y-3">{active.map((s) => <Item key={s.id} s={s} />)}</ul>
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past-h" className="space-y-2">
              <h2 id="past-h" className="text-section text-slate-900">{t('Past passes ({0})', past.length)}</h2>
              <ul className="space-y-3">{past.map((s) => <Item key={s.id} s={s} />)}</ul>
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        isOpen={!!revoking}
        title={t('Revoke this doctor\'s access?')}
        confirmLabel={t('Revoke now')}
        tone="danger"
        busy={busy}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      >
        {t('The doctor will immediately lose access to the records shared with this pass.')}
      </ConfirmDialog>
    </main>
  );
};
