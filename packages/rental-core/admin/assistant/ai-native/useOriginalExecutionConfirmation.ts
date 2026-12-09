import { useRef } from 'react';

/** ConfirmAction dispatches the latest callback even if its prompt opened on
 * older material. Require the exact preparation visible when it was opened. */
export function useOriginalExecutionConfirmation<T extends { ready: boolean; busy: boolean }>(
  preparation: T, snapshot: () => T, current: () => boolean,
) {
  const opened = useRef<T | null>(null);
  return {
    onStateChange(next: string) {
      if (next === 'idle') opened.current = null;
      if (next === 'confirming') opened.current = preparation.ready && !preparation.busy && current() ? preparation : null;
    },
    requireCurrent() {
      const reviewed = opened.current;
      opened.current = null;
      if (!reviewed || reviewed !== snapshot() || !current()) throw Error('AI_SCOPE_CHANGED');
    },
  };
}
