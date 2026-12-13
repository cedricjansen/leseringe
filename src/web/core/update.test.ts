import { describe, expect, it, vi } from 'vitest';
import { CHECK_INTERVAL_MS, watchForUpdates } from './update.ts';

function fakeDocument() {
  const listeners = new Set<() => void>();
  const target = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, l: () => void) => void listeners.add(l),
    removeEventListener: (_: string, l: () => void) => void listeners.delete(l),
  };
  return { target, show: () => listeners.forEach((l) => l()), listeners };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('NFR-REL-004: open apps move to a new release without reinstalling', () => {
  it('reloads when the app is resumed and the server has another version', async () => {
    let time = 0;
    const doc = fakeDocument();
    const reload = vi.fn();
    let server = '1.0.0-aaaaaaa';
    watchForUpdates({ current: '1.0.0-aaaaaaa', fetchVersion: async () => server, reload, now: () => time, target: doc.target as never });

    time = CHECK_INTERVAL_MS;
    doc.show();
    await flush();
    expect(reload).not.toHaveBeenCalled();

    server = '1.1.0-bbbbbbb';
    time += 1000;
    doc.show();
    await flush();
    expect(reload).not.toHaveBeenCalled();

    time += CHECK_INTERVAL_MS;
    doc.show();
    await flush();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays put when offline or hidden, and can be stopped', async () => {
    let time = CHECK_INTERVAL_MS;
    const doc = fakeDocument();
    const reload = vi.fn();
    const stop = watchForUpdates({
      current: 'a',
      fetchVersion: async () => Promise.reject(new Error('offline')),
      reload,
      now: () => time,
      target: doc.target as never,
    });
    doc.show();
    doc.target.visibilityState = 'hidden';
    time *= 3;
    doc.show();
    await flush();
    expect(reload).not.toHaveBeenCalled();
    stop();
    expect(doc.listeners.size).toBe(0);
  });
});
