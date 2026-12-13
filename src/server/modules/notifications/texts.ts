import type { Language } from './db/notifications.ts';

/** What a notification says. */
export interface Message {
  readonly title: string;
  readonly body: string;
  /** A newer message with the same tag replaces an older one on the device. */
  readonly tag: string;
  /** Where a tap leads. */
  readonly url: string;
}

export type NotificationEvent =
  | { readonly kind: 'started' | 'finished'; readonly name: string; readonly bookId: string; readonly title: string }
  | { readonly kind: 'reaction'; readonly name: string; readonly bookId: string; readonly title: string; readonly emoji: string; readonly entry: 'started' | 'finished' }
  | { readonly kind: 'test' };

const TEXTS = {
  en: {
    started: '{name} started reading',
    finished: '{name} finished a book',
    reaction: '{name} reacted {emoji}',
    reactionBody: 'to “{title}”',
    test: 'Notifications are on',
    testBody: 'This device will tell you what your groups are reading.',
  },
  de: {
    started: '{name} liest ein neues Buch',
    finished: '{name} hat ein Buch beendet',
    reaction: '{name} hat mit {emoji} reagiert',
    reactionBody: 'auf „{title}“',
    test: 'Benachrichtigungen sind an',
    testBody: 'Dieses Gerät sagt dir, was deine Gruppen lesen.',
  },
} as const;

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

/** FR-NOTIF-001: the text of one event, in the device's language. */
export function messageOf(event: NotificationEvent, language: Language): Message {
  const texts = TEXTS[language];
  if (event.kind === 'test') return { title: texts.test, body: texts.testBody, tag: 'test', url: '/me' };
  const values = { name: event.name, title: event.title, emoji: event.kind === 'reaction' ? event.emoji : '' };
  if (event.kind === 'reaction') {
    return { title: fill(texts.reaction, values), body: fill(texts.reactionBody, values), tag: `reaction-${event.bookId}-${event.entry}`, url: '/activity' };
  }
  return { title: fill(texts[event.kind], values), body: event.title, tag: `${event.kind}-${event.bookId}`, url: '/activity' };
}
