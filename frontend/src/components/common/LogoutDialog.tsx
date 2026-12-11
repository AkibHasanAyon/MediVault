import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from './ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { sharingApi } from '../../api/sharing';
import { t } from '../../i18n';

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
      title={t('Log out of MediVault?')}
      confirmLabel={t('Log Out')}
      cancelLabel={t('Stay signed in')}
      tone="danger"
      busy={busy}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <p>{t('This closes your workspace on this device.')}</p>
      {user?.role === 'PATIENT' && activeShares !== null && activeShares > 0 && (
        <p className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-secondary">
          {t('{0} access to your shared records. Logging out does not end that access — it lasts until the pass expires unless you revoke it.', activeShares === 1 ? t('A doctor still has') : t('{0} doctors still have', activeShares))}
        </p>
      )}
    </ConfirmDialog>
  );
};
