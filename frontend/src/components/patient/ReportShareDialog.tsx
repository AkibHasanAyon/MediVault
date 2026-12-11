import React, { useEffect, useState } from 'react';
import { Copy, AlertTriangle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { reportsApi, MonthlyReport, ReportShareLink } from '../../api/reports';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, dateLocale } from '../../i18n';

const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Temporary report link (Designs P30–P30a): one report, read-only, expires, revocable. */
export const ReportShareDialog: React.FC<{ report: MonthlyReport | null; title: string; onClose: () => void }> = ({ report, title, onClose }) => {
  const { showToast } = useToast();
  const [links, setLinks] = useState<ReportShareLink[] | null>(null);
  const [days, setDays] = useState<1 | 3 | 7>(7);
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!report) return;
    try {
      setLinks(await reportsApi.shareLinks(report.id));
    } catch {
      setLinks([]);
    }
  };

  useEffect(() => {
    setCreated(null);
    setLinks(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  const create = async () => {
    if (!report) return;
    setBusy(true);
    try {
      const link = await reportsApi.createShareLink(report.id, days);
      setCreated(`${window.location.origin}${link.path}`);
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('The link could not be created.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await reportsApi.revokeShareLink(id);
      showToast(t('Link revoked. It no longer opens the report.'));
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not revoke.')), 'error');
    }
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created);
      showToast(t('Link copied.'));
    } catch {
      showToast(t('Copy failed — select the link and copy it.'), 'error');
    }
  };

  return (
    <Modal isOpen={!!report} onClose={onClose} title={t('Share {0}', title)}>
      <div className="space-y-4">
        <ul className="text-secondary text-slate-700 list-disc pl-5 space-y-1">
          <li>{t('Read-only: only this report\'s PDF. Other months, your records and family profiles are not included.')}</li>
          <li><strong>{t('Anyone with the link can open it')}</strong> {t('until it expires. Send it through a channel you trust.')}</li>
          <li>{t('You can revoke it any time; copies someone already downloaded cannot be recalled.')}</li>
        </ul>
        {created ? (
          <div className="space-y-2">
            <p className="text-label text-slate-800">{t('Your link (shown once):')}</p>
            <code className="block text-secondary bg-slate-50 border border-slate-200 rounded-lg p-2 break-all">{created}</code>
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label">
              <Copy className="w-4 h-4" /> {t('Copy link')}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="text-caption text-slate-600">{t('Link works for')}</span>
              <select value={days} onChange={(e) => setDays(Number(e.target.value) as 1 | 3 | 7)} className="block px-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white">
                <option value={1}>{t('1 day')}</option>
                <option value={3}>{t('3 days')}</option>
                <option value={7}>{t('7 days')}</option>
              </select>
            </label>
            <button type="button" onClick={create} disabled={busy} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-60">
              {busy ? t('Creating…') : t('Create temporary link')}
            </button>
          </div>
        )}
        <div>
          <h3 className="text-label text-slate-800 mb-1">{t('Links for this report')}</h3>
          {links === null ? (
            <p className="text-caption text-slate-500">{t('Loading…')}</p>
          ) : links.length === 0 ? (
            <p className="text-caption text-slate-500">{t('None yet.')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {links.map((l) => (
                <li key={l.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-secondary">
                  <span>
                    <span className={l.status === 'ACTIVE' ? 'text-emerald-800 font-semibold' : 'text-slate-500'}>
                      {l.status === 'ACTIVE' ? t('Active') : l.status === 'REVOKED' ? t('Revoked') : t('Expired')}
                    </span>{' '}{t('· created {0} · {1} · opened {2} time{3}', when(l.created_at), l.status === 'ACTIVE' ? t('ends {0}', when(l.expires_at)) : '', l.view_count, pl(l.view_count))}
                  </span>
                  {l.status === 'ACTIVE' && (
                    <button type="button" onClick={() => revoke(l.id)} className="text-label text-rose-700 hover:underline">
                      {t('Revoke')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-caption text-slate-500 flex items-start gap-1">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" /> {t('To share with a doctor in person, a QR pass is safer: it is time-limited and logs every view.')}
        </p>
      </div>
    </Modal>
  );
};
