// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { directionBetween, transition } from './transition.ts';

function fakeDocument(options: { supported: boolean; reduced?: boolean }) {
  const root = { dataset: {} as Record<string, string> };
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const start = vi.fn((update: () => void) => {
    update();
    return { finished };
  });
  const doc = {
    documentElement: root,
    defaultView: { matchMedia: () => ({ matches: options.reduced ?? false }) },
    ...(options.supported ? { startViewTransition: start } : {}),
  } as unknown as Document;
  return { doc, root, start, finish };
}

describe('NFR-UI-001: page changes are animated as on the iPhone', () => {
  it('runs the change in a view transition, marked with its direction', async () => {
    const { doc, root, start, finish } = fakeDocument({ supported: true });
    const update = vi.fn();
    transition('forward', update, doc);
    expect(start).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledOnce();
    expect(root.dataset['nav']).toBe('forward');
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.dataset['nav']).toBeUndefined();
  });

  it('changes at once without view transitions, or with reduced motion', () => {
    for (const options of [{ supported: false }, { supported: true, reduced: true }]) {
      const { doc, start } = fakeDocument(options);
      const update = vi.fn();
      transition('back', update, doc);
      expect(update).toHaveBeenCalledOnce();
      expect(start).not.toHaveBeenCalled();
    }
  });

  it('goes forward when deeper, back when up, and fades at the same level', () => {
    expect([directionBetween(0, 2), directionBetween(2, 1), directionBetween(1, 1)]).toEqual(['forward', 'back', 'fade']);
  });
});
