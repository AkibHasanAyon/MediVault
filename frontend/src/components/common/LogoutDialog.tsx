import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from './ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { sharingApi } from '../../api/sharing';

interface LogoutDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Logout confirmation (Designs P34f). For patients it also says whether a doctor still has
 * access: logging out does not end an active share — it keeps its expiry unless revoked.
 */
export const LogoutDialog: React.FC<LogoutDialogProps> = ({ isOpen, onClose }) => {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [activeShares, setActiveShares] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen || user?.role !== 'PATIENT') return;
    setActiveShares(null);
    sharingApi
      .listActiveShares()
      .then((shares) => setActiveShares(shares.length))
      .catch(() => setActiveShares(null));
  }, [isOpen, user?.role]);

  const confirm = async () => {
    setBusy(true);
    await logout();
    setBusy(false);
    onClose();
    navigate('/login', { replace: true });
  };

  return (
    <ConfirmDialog
      isOpen={isOpen}
      title={t('logout_title')}
      confirmLabel={t('logout')}
      cancelLabel={t('stay_signed_in')}
      tone="danger"
      busy={busy}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <p>{t('logout_body')}</p>
      {user?.role === 'PATIENT' && activeShares !== null && activeShares > 0 && (
        <p className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-secondary">
          {activeShares === 1 ? 'A doctor still has' : `${activeShares} doctors still have`} access to your shared records.
          Logging out does not end that access — it lasts until the pass expires unless you revoke it.
        </p>
      )}
    </ConfirmDialog>
  );
};
