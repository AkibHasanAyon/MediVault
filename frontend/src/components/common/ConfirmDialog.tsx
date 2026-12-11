import React from 'react';
import { Modal } from './Modal';
import { t } from '../../i18n';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Destructive actions (logout with active shares, revoke, delete) use the danger style. */
  tone?: 'default' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  busy = false,
  onConfirm,
  onCancel,
}) => (
  <Modal isOpen={isOpen} onClose={onCancel} title={title} maxWidth="sm">
    <div className="space-y-5">
      <div className="text-body text-slate-700">{children}</div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-touch px-4 rounded-xl border border-slate-200 text-label text-slate-700 hover:bg-slate-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`min-h-touch px-5 rounded-xl text-label text-white disabled:opacity-50 ${
            tone === 'danger' ? 'bg-medivault-danger hover:brightness-95' : 'bg-medivault-primary hover:bg-medivault-primaryDark'
          }`}
        >
          {busy ? t('Please wait…') : confirmLabel}
        </button>
      </div>
    </div>
  </Modal>
);
