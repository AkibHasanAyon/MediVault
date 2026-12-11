import React, { useEffect, useRef } from 'react';
import { t } from '../../i18n';

interface Props {
  value: string;
  onChange: (code: string) => void;
  /** Called once all six digits are present (typed or pasted). */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}

const LENGTH = 6;
// Bangla digits (০-৯) typed on a Bangla keyboard count as their ASCII digits.
const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
const digitsOnly = (s: string) => toAscii(s).replace(/\D/g, '');

/** Six single-digit boxes with paste, backspace and arrow-key support (design P03c). */
export const OtpInput: React.FC<Props> = ({ value, onChange, onComplete, disabled, invalid, autoFocus }) => {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: LENGTH }, (_, i) => value[i] || '');

  useEffect(() => {
    if (autoFocus) refs.current[Math.min(value.length, LENGTH - 1)]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  useEffect(() => {
    // After a failed attempt the parent clears the code: return focus to the first box.
    if (value === '' && !disabled) refs.current[0]?.focus();
  }, [value, disabled]);

  useEffect(() => {
    // When flagged (incomplete or wrong), put the cursor in the first empty box.
    if (invalid && !disabled) refs.current[Math.min(value.length, LENGTH - 1)]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invalid]);

  const commit = (next: string, focusIndex: number) => {
    const code = next.slice(0, LENGTH);
    onChange(code);
    refs.current[Math.min(focusIndex, LENGTH - 1)]?.focus();
    if (code.length === LENGTH && onComplete) onComplete(code);
  };

  const setAt = (index: number, raw: string) => {
    const incoming = digitsOnly(raw);
    if (!incoming) return;
    // Overwrite from this box on, keeping later digits; several digits at once (autofill,
    // fast typing) spread across the boxes. Boxes are never left with gaps.
    const head = value.slice(0, index);
    const next = head + incoming + value.slice(head.length + incoming.length);
    commit(next, head.length + incoming.length);
  };

  const onKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[index]) {
        onChange(value.slice(0, index) + value.slice(index + 1));
      } else if (index > 0) {
        onChange(value.slice(0, index - 1) + value.slice(index));
        refs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      refs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < LENGTH - 1) {
      refs.current[index + 1]?.focus();
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = digitsOnly(e.clipboardData.getData('text'));
    if (!pasted) return;
    e.preventDefault();
    commit(pasted, pasted.length);
  };

  return (
    <div className="flex justify-center gap-2 sm:gap-3" role="group" aria-label={t('6-digit verification code')}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={LENGTH}
          value={d}
          disabled={disabled}
          aria-label={t('Digit {0}', i + 1)}
          aria-invalid={invalid || undefined}
          onChange={(e) => setAt(i, e.target.value.replace(d, '') || e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={onPaste}
          onFocus={(e) => e.target.select()}
          className={`w-11 h-14 sm:w-12 text-center text-xl font-mono font-bold rounded-xl border bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-medivault-disabled ${
            invalid ? 'border-rose-400' : 'border-slate-300'
          }`}
        />
      ))}
    </div>
  );
};
