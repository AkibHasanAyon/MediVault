import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type Tone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: Tone;
  message: string;
}

interface ToastContextType {
  showToast: (message: string, tone?: Tone) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const STYLE: Record<Tone, { cls: string; Icon: React.FC<{ className?: string }> }> = {
  success: { cls: 'bg-emerald-50 border-emerald-300 text-emerald-900', Icon: CheckCircle2 },
  error: { cls: 'bg-rose-50 border-rose-300 text-rose-900', Icon: AlertCircle },
  info: { cls: 'bg-sky-50 border-sky-300 text-sky-900', Icon: Info },
};

/** App-wide toasts, rendered above modals. Errors stay longer than confirmations. */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = (id: number) => setToasts((all) => all.filter((t) => t.id !== id));

  const showToast = useCallback((message: string, tone: Tone = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-2), { id, tone, message }]);
    window.setTimeout(() => dismiss(id), tone === 'error' ? 10000 : 5000);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[70] space-y-2" aria-live="polite">
        {toasts.map((t) => {
          const { cls, Icon } = STYLE[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={`p-3.5 rounded-xl border shadow-lg flex items-start justify-between gap-2 text-secondary ${cls}`}
            >
              <span className="flex items-start gap-2">
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="whitespace-pre-line">{t.message}</span>
              </span>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
};
