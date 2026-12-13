import { describe, expect, it } from 'vitest';
import { formatWait } from './AuthScreen.tsx';

describe('NFR-SEC-007: the countdown until a new code can be sent', () => {
  it('shows minutes and seconds', () => {
    expect([formatWait(120), formatWait(105), formatWait(9), formatWait(0)]).toEqual(['2:00', '1:45', '0:09', '0:00']);
  });
});
