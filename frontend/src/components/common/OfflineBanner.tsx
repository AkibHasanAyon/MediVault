import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

/** Tells the user when the browser is offline, so failed saves are not a mystery (Designs/07). */
export const OfflineBanner: React.FC = () => {
  const { t } = useLanguage();
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  if (online) return null;
  return (
    <div role="alert" className="bg-amber-100 border-b border-amber-300 text-amber-900 text-secondary px-4 py-2 flex items-center justify-center gap-2">
      <WifiOff className="w-4 h-4" />
      <span>{t('You are offline. Changes will not be saved until your connection returns.')}</span>
    </div>
  );
};
