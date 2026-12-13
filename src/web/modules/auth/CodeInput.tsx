import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useI18n } from '../../core/i18n.ts';

export const CODE_LENGTH = 6;

/**
 * The emailed code as six boxes, one digit each. Typing moves to the next box, Backspace goes
 * back, and a pasted or autofilled code (the iPhone offers it from Mail) fills all boxes at once.
 * Once all digits are there, onComplete runs with the code.
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  disabled = false,
}: {
  readonly value: string;
  readonly onChange: (code: string) => void;
  readonly onComplete: (code: string) => void;
  readonly disabled?: boolean;
}) {
  const { t } = useI18n();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // The newest code, also before React has shown it: focus moves within the same keystroke.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const focus = (index: number) => {
    const box = boxes.current[Math.max(0, Math.min(index, CODE_LENGTH - 1))];
    box?.focus();
    box?.select();
  };

  // Start in the first box; after a wrong code the boxes are cleared, and the first gets focus.
  useEffect(() => {
    if (value === '') focus(0);
  }, [value]);

  /** Puts digits in from a box onwards, overwriting what was there. */
  function enter(index: number, text: string) {
    const digits = text.replace(/\D/g, '');
    if (!digits) return;
    // A whole code always starts at the first box, wherever it was pasted.
    const current = latest.current;
    const start = digits.length >= CODE_LENGTH ? 0 : Math.min(index, current.length);
    const next = (current.slice(0, start) + digits + current.slice(start + digits.length)).slice(0, CODE_LENGTH);
    latest.current = next;
    onChange(next);
    if (next.length === CODE_LENGTH) {
      boxes.current[CODE_LENGTH - 1]?.blur();
      onComplete(next);
    } else {
      focus(start + digits.length);
    }
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      event.preventDefault();
      // An empty box: remove the digit before it.
      const current = latest.current;
      const at = current[index] === undefined ? index - 1 : index;
      if (at < 0) return;
      latest.current = current.slice(0, at) + current.slice(at + 1);
      onChange(latest.current);
      focus(at);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focus(Math.min(index + 1, latest.current.length));
    }
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    enter(index, event.clipboardData.getData('text'));
  }

  return (
    <div className="code-boxes" role="group" aria-label={t('auth.code')}>
      {Array.from({ length: CODE_LENGTH }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            boxes.current[index] = element;
          }}
          className="code-box"
          aria-label={t('auth.digit', { n: index + 1, total: CODE_LENGTH })}
          value={value[index] ?? ''}
          // The browser fills in a whole code here; the other boxes get it from there.
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          inputMode="numeric"
          pattern="[0-9]*"
          disabled={disabled}
          onFocus={(e) => {
            // Boxes fill in order: a tap on a later empty box goes to the first empty one.
            if (index > latest.current.length) focus(latest.current.length);
            else e.target.select();
          }}
          onChange={(e) => enter(index, e.target.value.replace(value[index] ?? '', '') || e.target.value)}
          onKeyDown={(e) => onKeyDown(index, e)}
          onPaste={(e) => onPaste(index, e)}
        />
      ))}
    </div>
  );
}
