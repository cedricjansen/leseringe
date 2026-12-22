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

/** What an Activity entry is about: a start, a finish or a milestone (FR-BOARD-008). */
export type EntryKind = 'started' | 'finished' | 'ring' | 'rings';

export type NotificationEvent =
  | { readonly kind: 'started' | 'finished'; readonly name: string; readonly bookId: string; readonly title: string }
  | { readonly kind: 'reaction'; readonly name: string; readonly bookId: string; readonly title: string; readonly emoji: string; readonly entry: EntryKind }
  | {
      /** FR-COMMENT-005, FR-COMMENT-008: a comment on one's entry, a reply to one, or a mention. */
      readonly kind: 'comment' | 'reply' | 'mention';
      readonly name: string;
      readonly bookId: string;
      readonly title: string;
      readonly entry: EntryKind;
      /** The comment's start, mentions written as "@Name". */
      readonly text: string;
    }
  | { readonly kind: 'test' };

const TEXTS = {
  en: {
    started: '{name} started reading',
    finished: '{name} finished a book',
    reaction: '{name} reacted {emoji}',
    reactionBody: 'to “{title}”',
    comment: '{name} commented on “{title}”',
    reply: '{name} replied to you on “{title}”',
    mention: '{name} mentioned you on “{title}”',
    test: 'Notifications are on',
    testBody: 'We’ll let you know what your groups are reading.',
  },
  es: {
    started: '{name} empezó a leer',
    finished: '{name} terminó un libro',
    reaction: '{name} reaccionó con {emoji}',
    reactionBody: 'a “{title}”',
    comment: '{name} comentó en “{title}”',
    reply: '{name} te respondió en “{title}”',
    mention: '{name} te mencionó en “{title}”',
    test: 'Las notificaciones están activadas',
    testBody: 'Te avisaremos qué leen tus grupos.',
  },
  de: {
    started: '{name} liest ein neues Buch',
    finished: '{name} hat ein Buch gelesen',
    reaction: '{name} hat mit {emoji} reagiert',
    reactionBody: 'auf „{title}“',
    comment: '{name} hat „{title}“ kommentiert',
    reply: '{name} hat dir zu „{title}“ geantwortet',
    mention: '{name} hat dich bei „{title}“ erwähnt',
    test: 'Benachrichtigungen sind an',
    testBody: 'Du erfährst jetzt, was deine Gruppen lesen.',
  },
  is: {
    started: '{name} byrjaði að lesa',
    finished: '{name} kláraði bók',
    reaction: '{name} brást við með {emoji}',
    reactionBody: 'við „{title}“',
    comment: '{name} skrifaði athugasemd við „{title}“',
    reply: '{name} svaraði þér við „{title}“',
    mention: '{name} nefndi þig við „{title}“',
    test: 'Kveikt er á tilkynningum',
    testBody: 'Við látum þig vita hvað hóparnir þínir eru að lesa.',
  },
} as const;

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

/** FR-NOTIF-001: the text of one event, in the device's language. */
export function messageOf(event: NotificationEvent, language: Language): Message {
  const texts = TEXTS[language];
  if (event.kind === 'test') return { title: texts.test, body: texts.testBody, tag: 'test', url: '/me' };
  if (event.kind === 'comment' || event.kind === 'reply' || event.kind === 'mention') {
    // A tap opens the book's page, where every thread of the book is gathered (FR-COMMENT-003).
    return {
      title: fill(texts[event.kind], { name: event.name, title: event.title }),
      body: event.text,
      tag: `comment-${event.bookId}-${event.entry}`,
      url: `/activity/book/${encodeURIComponent(event.bookId)}`,
    };
  }
  const values = { name: event.name, title: event.title, emoji: event.kind === 'reaction' ? event.emoji : '' };
  if (event.kind === 'reaction') {
    return { title: fill(texts.reaction, values), body: fill(texts.reactionBody, values), tag: `reaction-${event.bookId}-${event.entry}`, url: '/activity' };
  }
  return { title: fill(texts[event.kind], values), body: event.title, tag: `${event.kind}-${event.bookId}`, url: '/activity' };
}
