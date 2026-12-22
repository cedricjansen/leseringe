import type { Queryable } from '../../../core/db/pool.ts';
import { isUuid } from '../../../core/db/ids.ts';

/** A device that turned notifications on. */
export interface Subscription {
  readonly endpoint: string;
  readonly userId: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly language: Language;
}

/** NFR-I18N-003, NFR-I18N-004: the languages a device's notifications are written in. */
export type Language = 'en' | 'de' | 'es' | 'is';
export const LANGUAGES: readonly Language[] = ['en', 'de', 'es', 'is'];

/** FR-NOTIF-001: what a person is told about. */
export interface NotificationSettings {
  readonly reactions: boolean;
  readonly finished: boolean;
  readonly started: boolean;
  /** FR-COMMENT-005: comments on one's entries and replies to one's comments. */
  readonly comments: boolean;
  /** FR-COMMENT-008: being mentioned in a comment. */
  readonly mentions: boolean;
}
export type Topic = keyof NotificationSettings;

export const DEFAULT_SETTINGS: NotificationSettings = { reactions: true, finished: true, started: true, comments: true, mentions: true };

/** The most devices one person keeps; a further one replaces the oldest. */
export const MAX_DEVICES = 10;

/**
 * Adds a device, or gives it to this person: a phone that changed hands gets the new person's
 * notifications only.
 */
export async function saveSubscription(db: Queryable, subscription: Subscription): Promise<void> {
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, language) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, p256dh = $3, auth = $4, language = $5, created_at = now()`,
    [subscription.endpoint, subscription.userId, subscription.p256dh, subscription.auth, subscription.language],
  );
  await db.query(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2)`,
    [subscription.userId, MAX_DEVICES],
  );
}

/** Removes one of this person's devices. */
export async function removeSubscription(db: Queryable, userId: string, endpoint: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const result = await db.query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
  return result.rowCount === 1;
}

/** A device the push service no longer knows. */
export async function forgetEndpoint(db: Queryable, endpoint: string): Promise<void> {
  await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
}

/** Whether this device belongs to this person. */
export async function hasSubscription(db: Queryable, userId: string, endpoint: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const result = await db.query('SELECT 1 FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
  return result.rows.length > 0;
}

/** The devices of those people who want to hear about `topic`. */
export async function devicesFor(db: Queryable, userIds: readonly string[], topic: Topic): Promise<Subscription[]> {
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return [];
  const column = { reactions: 'reactions', finished: 'finished', started: 'started', comments: 'comments', mentions: 'mentions' }[topic];
  const result = await db.query<{ endpoint: string; user_id: string; p256dh: string; auth: string; language: Language }>(
    `SELECT p.endpoint, p.user_id, p.p256dh, p.auth, p.language
       FROM push_subscriptions p LEFT JOIN notification_settings s ON s.user_id = p.user_id
      WHERE p.user_id = ANY($1::uuid[])
        AND COALESCE(CASE $2 WHEN 'reactions' THEN s.reactions WHEN 'finished' THEN s.finished WHEN 'started' THEN s.started
                             WHEN 'comments' THEN s.comments ELSE s.mentions END, true)`,
    [ids, column],
  );
  return result.rows.map((r) => ({ endpoint: r.endpoint, userId: r.user_id, p256dh: r.p256dh, auth: r.auth, language: r.language }));
}

/** All of one person's devices, whatever they want to hear about (for a test message). */
export async function devicesOf(db: Queryable, userId: string): Promise<Subscription[]> {
  if (!isUuid(userId)) return [];
  const result = await db.query<{ endpoint: string; user_id: string; p256dh: string; auth: string; language: Language }>(
    'SELECT endpoint, user_id, p256dh, auth, language FROM push_subscriptions WHERE user_id = $1',
    [userId],
  );
  return result.rows.map((r) => ({ endpoint: r.endpoint, userId: r.user_id, p256dh: r.p256dh, auth: r.auth, language: r.language }));
}

export async function settingsOf(db: Queryable, userId: string): Promise<NotificationSettings> {
  if (!isUuid(userId)) return DEFAULT_SETTINGS;
  const result = await db.query<NotificationSettings>('SELECT reactions, finished, started, comments, mentions FROM notification_settings WHERE user_id = $1', [userId]);
  return result.rows[0] ?? DEFAULT_SETTINGS;
}

export async function saveSettings(db: Queryable, userId: string, settings: NotificationSettings): Promise<void> {
  await db.query(
    `INSERT INTO notification_settings (user_id, reactions, finished, started, comments, mentions) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET reactions = $2, finished = $3, started = $4, comments = $5, mentions = $6`,
    [userId, settings.reactions, settings.finished, settings.started, settings.comments, settings.mentions],
  );
}
