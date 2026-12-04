import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { Modal } from '../common/Modal';
import { queueApi, QueueEntry, TokenMessage } from '../../api/queue';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';

export const MESSAGE_LABEL: Record<string, { text: string; cls: string }> = {
  SUBMITTED: { text: 'Message sent (delivery not confirmed)', cls: 'text-slate-600' },
  FAILED: { text: 'Message failed', cls: 'text-rose-700' },
  NO_CONTACT: { text: 'No email — tell them in person', cls: 'text-amber-700' },
};

/** Token message preview and resend (Design A07): "sent" is never shown as "delivered". */
export const TokenMessageDialog: React.FC<{ entry: QueueEntry | null; onClose: () => void; onChanged: () => void }> = ({ entry, onClose, onChanged }) => {
  const { showToast } = useToast();
  const [msg, setMsg] = useState<TokenMessage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setMsg(null);
    setError(null);
    if (!entry) return;
    queueApi
      .getMessage(entry.id)
      .then(setMsg)
      .catch((err) => setError(getApiErrorMessage(err, 'The message could not be loaded.')));
  }, [entry]);

  const resend = async () => {
    if (!entry) return;
    setSending(true);
    try {
      const m = await queueApi.resendMessage(entry.id);
      setMsg(m);
      onChanged();
      showToast(m.status === 'SUBMITTED' ? 'Message sent again.' : m.status === 'NO_CONTACT' ? 'No email on file — nothing was sent.' : 'Sending failed again.', m.status === 'SUBMITTED' ? 'success' : 'error');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not resend.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const canResend = entry && (entry.state === 'WAITING' || entry.state === 'CALLED_IN') && msg?.has_email;

  return (
    <Modal isOpen={!!entry} onClose={onClose} title={entry ? `Message for ${entry.token_display}` : ''}>
      {error ? (
        <p className="text-secondary text-rose-700">{error}</p>
      ) : !msg ? (
        <p className="text-secondary text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          <p className={`text-label ${MESSAGE_LABEL[msg.status || '']?.cls || 'text-slate-600'}`}>
            {msg.status ? MESSAGE_LABEL[msg.status].text : 'Not sent yet'}
            {msg.notified_at ? ` · ${new Date(msg.notified_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
          </p>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-caption text-slate-500 flex items-center gap-1">
              <Mail className="w-3.5 h-3.5" /> {msg.subject}
            </p>
            <p className="text-secondary text-slate-800 mt-1">{msg.body}</p>
          </div>
          {!msg.has_email && (
            <p className="text-secondary text-amber-800">This patient has no email on file, so MediVault cannot send it. Tell them the token in person.</p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700">
              Close
            </button>
            {canResend && (
              <button type="button" onClick={resend} disabled={sending} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-60">
                {sending ? 'Sending…' : 'Send again'}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
