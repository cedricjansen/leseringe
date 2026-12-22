import { useEffect, useSyncExternalStore } from 'react';

interface Message {
  readonly id: number;
  readonly text: string;
  readonly undo?: { readonly label: string; readonly run: () => void };
}

const SHOWN_MS = 4500;
let message: Message | null = null;
let last = 0;
const listeners = new Set<() => void>();
const put = (next: Message | null) => {
  message = next;
  for (const listener of listeners) listener();
};

/** FR-LIST-002: a short message above the tab bar, with a way to take the action back. */
export function showToast(text: string, undo?: Message['undo']): void {
  put({ id: ++last, text, ...(undo ? { undo } : {}) });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function Toast() {
  const shown = useSyncExternalStore(subscribe, () => message);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => put(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const undo = shown?.undo;
  return (
    <div className="toast-line" aria-live="polite">
      {shown && (
        <div className="toast" key={shown.id}>
          <span>{shown.text}</span>
          {undo && (
            <button
              type="button"
              onClick={() => {
                put(null);
                undo.run();
              }}
            >
              {undo.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
