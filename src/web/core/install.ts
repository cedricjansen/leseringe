/** NFR-UX-002: helping people add the app to their home screen. */

/** How the app can be added here: steps to follow (iPhone, iPad), a button (Chrome), or not at all. */
export type InstallWay = 'steps' | 'button' | 'none';

/** After "Not now" inside the app, the banner waits this long. */
export const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
const SNOOZE_KEY = 'leseringe.install.snoozed';

export interface Device {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
  /** Running from the home screen (or as an installed app). */
  readonly standalone: boolean;
  /** The browser offered its own install prompt (Chrome, Edge, Samsung Internet). */
  readonly canPrompt: boolean;
}

/** iPhone, iPod or iPad (iPads also call themselves a Mac, but have a touch screen). */
export function isApple(device: Pick<Device, 'userAgent' | 'maxTouchPoints'>): boolean {
  return /iPhone|iPad|iPod/.test(device.userAgent) || (/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
}

export function installWay(device: Device): InstallWay {
  if (device.standalone) return 'none';
  if (device.canPrompt) return 'button';
  return isApple(device) ? 'steps' : 'none';
}

export function isSnoozed(storage: Pick<Storage, 'getItem'>, now: number): boolean {
  const until = Number(storage.getItem(SNOOZE_KEY) ?? 0);
  return Number.isFinite(until) && until > now;
}

export function snooze(storage: Pick<Storage, 'setItem'>, now: number): void {
  storage.setItem(SNOOZE_KEY, String(now + SNOOZE_MS));
}

/** The browser's own install prompt (not in TypeScript's DOM types). */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

// Chrome offers the prompt once, early: kept until the banner's button is tapped.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    for (const listener of listeners) listener();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    for (const listener of listeners) listener();
  });
}

export function onInstallChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentDevice(): Device {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
    canPrompt: deferred !== null,
  };
}

/** Shows the browser's install prompt; true if the app was installed. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  for (const listener of listeners) listener();
  return outcome === 'accepted';
}
