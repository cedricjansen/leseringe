import type { Queryable } from '../../core/db/pool.ts';
import type { Logger } from '../../core/log.ts';
import { findUser } from '../auth/index.ts';
import { peopleOf } from '../groups/index.ts';
import { devicesFor, devicesOf, forgetEndpoint, type Subscription, type Topic } from './db/notifications.ts';
import type { Sender } from './push.ts';
import { messageOf, type NotificationEvent } from './texts.ts';

/** What other modules tell this one; each call returns at once, sending happens afterwards. */
export interface Notifier {
  /** FR-NOTIF-001: someone started a book; their groups hear of it. */
  started(actorId: string, book: { readonly id: string; readonly title: string }): void;
  /** FR-NOTIF-001: someone finished a book; their groups hear of it. */
  finished(actorId: string, book: { readonly id: string; readonly title: string }): void;
  /** Someone reacted to an entry; its owner hears of it. */
  reacted(actorId: string, ownerId: string, entry: { readonly bookId: string; readonly kind: 'started' | 'finished'; readonly title: string }, emoji: string): void;
  /**
   * FR-COMMENT-005, FR-COMMENT-008: someone wrote a comment. Those newly mentioned hear "mentioned
   * you"; the author of the comment it answers "replied to you"; the entry's owner "commented".
   * Each person hears once, the first that applies. An edit tells only the newly mentioned.
   */
  commented(
    actorId: string,
    entry: { readonly bookId: string; readonly kind: 'started' | 'finished'; readonly title: string; readonly owner: string },
    comment: { readonly id: string; readonly body: string; readonly answers: string | null; readonly mentioned: readonly string[]; readonly edit?: boolean },
  ): void;
}

/** How much of a comment a notification shows. */
const EXCERPT = 100;
const MENTION = /<@([0-9a-f-]{36})>/gi;

/** The same news is sent once within this time: e.g. a book finished, un-finished and finished again. */
export const REPEAT_MS = 60 * 60_000;

export interface NotifierOptions {
  readonly db: Queryable;
  readonly log: Logger;
  readonly send: Sender;
  readonly now?: () => number;
}

/** Sends to each device, forgets those that are gone; never logs who or what (NFR-LOG-002). */
export async function deliver(db: Queryable, log: Logger, send: Sender, devices: readonly Subscription[], event: NotificationEvent): Promise<number> {
  const results = await Promise.all(devices.map(async (device) => [device, await send(device, messageOf(event, device.language))] as const));
  for (const [device, result] of results) if (result === 'gone') await forgetEndpoint(db, device.endpoint);
  const failed = results.filter(([, result]) => result === 'failed').length;
  if (failed > 0) log.error({ event: 'push_error', errorCode: String(failed) });
  return results.filter(([, result]) => result === 'sent').length;
}

export function createNotifier({ db, log, send: sender, now = Date.now }: NotifierOptions): Notifier & { idle(): Promise<void>; test(userId: string): Promise<number> } {
  const recent = new Map<string, number>();
  const pending = new Set<Promise<void>>();

  /** True the first time within REPEAT_MS. */
  const fresh = (key: string) => {
    const time = now();
    for (const [old, at] of recent) if (time - at >= REPEAT_MS) recent.delete(old);
    if (recent.has(key)) return false;
    recent.set(key, time);
    return true;
  };

  const later = (work: () => Promise<void>) => {
    const task = work().catch((error: unknown) => log.error({ event: 'push_error', errorType: (error as Error).name }));
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };

  const tell = (key: string, topic: Topic, recipients: () => Promise<string[]>, event: (name: string) => NotificationEvent, actorId: string) => {
    if (!fresh(key)) return;
    later(async () => {
      const people = (await recipients()).filter((person) => person !== actorId);
      if (people.length === 0) return;
      const devices = await devicesFor(db, people, topic);
      if (devices.length === 0) return;
      const actor = await findUser(db, actorId);
      if (!actor) return;
      await deliver(db, log, sender, devices, event(actor.displayName));
    });
  };

  return {
    started: (actorId, book) =>
      tell(`started-${book.id}`, 'started', () => peopleOf(db, actorId, null), (name) => ({ kind: 'started', name, bookId: book.id, title: book.title }), actorId),
    finished: (actorId, book) =>
      tell(`finished-${book.id}`, 'finished', () => peopleOf(db, actorId, null), (name) => ({ kind: 'finished', name, bookId: book.id, title: book.title }), actorId),
    reacted: (actorId, ownerId, entry, emoji) =>
      tell(
        `reaction-${actorId}-${entry.bookId}-${entry.kind}`,
        'reactions',
        () => Promise.resolve([ownerId]),
        (name) => ({ kind: 'reaction', name, bookId: entry.bookId, title: entry.title, emoji, entry: entry.kind }),
        actorId,
      ),
    commented: (actorId, entry, comment) => {
      if (!fresh(`comment-${comment.id}${comment.edit ? `-${comment.body.length}-${comment.mentioned.join()}` : ''}`)) return;
      later(async () => {
        const actor = await findUser(db, actorId);
        if (!actor) return;
        // The comment's start, its mentions written with names.
        const names = new Map<string, string>();
        for (const id of comment.mentioned) {
          const person = await findUser(db, id);
          if (person) names.set(id.toLowerCase(), person.displayName);
        }
        const plain = comment.body.replace(MENTION, (_, id: string) => `@${names.get(id.toLowerCase()) ?? '…'}`).replace(/\s+/g, ' ');
        const chars = Array.from(plain);
        const text = chars.length > EXCERPT ? `${chars.slice(0, EXCERPT - 1).join('').trimEnd()}…` : plain;
        const told = new Set<string>([actorId]);
        const notify = async (people: readonly string[], topic: Topic, kind: 'comment' | 'reply' | 'mention') => {
          const now = people.filter((p) => !told.has(p));
          for (const person of now) told.add(person);
          if (now.length === 0) return;
          const devices = await devicesFor(db, now, topic);
          if (devices.length > 0) await deliver(db, log, sender, devices, { kind, name: actor.displayName, bookId: entry.bookId, title: entry.title, entry: entry.kind, text });
        };
        await notify(comment.mentioned, 'mentions', 'mention');
        if (comment.edit) return;
        if (comment.answers) await notify([comment.answers], 'comments', 'reply');
        await notify([entry.owner], 'comments', 'comment');
      });
    },
    test: async (userId) => deliver(db, log, sender, await devicesOf(db, userId), { kind: 'test' }),
    /** Waits for messages still being sent (tests, shutdown). */
    idle: async () => {
      while (pending.size > 0) await Promise.all([...pending]);
    },
  };
}
