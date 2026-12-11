import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, AlertTriangle, Pill, FileText, Eye, Ticket, CalendarClock, ShieldCheck, SlidersHorizontal, FlaskConical, Download } from 'lucide-react';
import { notificationsApi, AppNotification, NotificationKind } from '../../api/notifications';
import { t, dateLocale } from '../../i18n';

const POLL_MS = 60_000;
export const NOTIFICATIONS_REFRESH_EVENT = 'medivault:notifications-refresh';

const KIND_ICON: Record<NotificationKind, { Icon: React.FC<{ className?: string }>; cls: string }> = {
  DANGER_ALERT: { Icon: AlertTriangle, cls: 'text-rose-600' },
  PRESCRIPTION: { Icon: Pill, cls: 'text-medivault-primary' },
  DOCUMENT_READY: { Icon: FileText, cls: 'text-emerald-700' },
  DOCUMENT_FAILED: { Icon: FileText, cls: 'text-amber-700' },
  RECORDS_OPENED: { Icon: Eye, cls: 'text-sky-700' },
  QUEUE_TOKEN: { Icon: Ticket, cls: 'text-medivault-primary' },
  FOLLOW_UP: { Icon: CalendarClock, cls: 'text-amber-700' },
  ACCOUNT_APPROVED: { Icon: ShieldCheck, cls: 'text-emerald-700' },
  ALERT_RANGES: { Icon: SlidersHorizontal, cls: 'text-medivault-primary' },
  LAB_ORDER: { Icon: FlaskConical, cls: 'text-medivault-primary' },
  LAB_RESULT: { Icon: FlaskConical, cls: 'text-amber-700' },
  LAB_REVIEWED: { Icon: FlaskConical, cls: 'text-emerald-700' },
  REPORT_VIEWED: { Icon: Eye, cls: 'text-sky-700' },
  DATA_EXPORT: { Icon: Download, cls: 'text-slate-600' },
};

const timeAgo = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return t('just now');
  if (mins < 60) return t('{0} min ago', mins);
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return t('{0} h ago', hrs);
  return new Date(iso).toLocaleDateString(dateLocale());
};

/** Header bell: unread badge, latest notices, mark read (design P32). Polls while the tab is visible. */
export const NotificationBell: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [failed, setFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const res = await notificationsApi.list();
      setItems(res.data);
      setUnread(res.unread_count);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    // Other parts of the app can ask for an immediate refresh (e.g. after an approval check).
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, load);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, load);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = async (n: AppNotification) => {
    setOpen(false);
    if (!n.is_read) {
      setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)) ?? prev);
      setUnread((u) => Math.max(0, u - 1));
      notificationsApi.markRead(n.id).catch(() => load());
    }
    if (n.link && n.link.startsWith('/')) navigate(n.link);
  };

  const markAll = async () => {
    setItems((prev) => prev?.map((x) => ({ ...x, is_read: true })) ?? prev);
    setUnread(0);
    try {
      await notificationsApi.markAllRead();
    } catch {
      load();
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition min-h-touch min-w-[44px] flex items-center justify-center"
        aria-label={unread > 0 ? t('Notifications, {0} unread', unread) : t('Notifications')}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold leading-[18px] text-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('Notifications')}
          className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-16 sm:top-full sm:mt-2 sm:w-96 bg-white border border-slate-200 rounded-card shadow-xl z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <h2 className="text-card-title text-slate-900">{t('Notifications')}</h2>
            {unread > 0 && (
              <button type="button" onClick={markAll} className="flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                <CheckCheck className="w-4 h-4" /> {t('Mark all read')}
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {failed && !items ? (
              <p className="px-4 py-6 text-secondary text-slate-600">{t('Notifications could not be loaded. They will retry shortly.')}</p>
            ) : !items ? (
              <p className="px-4 py-6 text-secondary text-slate-500">{t('Loading…')}</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-secondary text-slate-600">
                {t('Nothing yet. New prescriptions, alerts, document results and serial tokens will appear here.')}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => {
                  const { Icon, cls } = KIND_ICON[n.kind] || { Icon: Bell, cls: 'text-slate-500' };
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => openItem(n)}
                        className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-slate-50 transition ${n.is_read ? '' : 'bg-teal-50/40'}`}
                      >
                        <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${cls}`} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-secondary ${n.is_read ? 'text-slate-700' : 'font-semibold text-slate-900'}`}>{n.title}</span>
                          {n.body && <span className="block text-caption text-slate-600 mt-0.5">{n.body}</span>}
                          <span className="block text-caption text-slate-500 mt-1">{timeAgo(n.created_at)}</span>
                        </span>
                        {!n.is_read && <span className="w-2 h-2 rounded-full bg-medivault-primary mt-2 shrink-0" aria-label={t('Unread')} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
