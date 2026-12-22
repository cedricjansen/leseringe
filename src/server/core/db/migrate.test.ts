import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyDatabase } from '../../../../tests/db.ts';
import { migrate } from './migrate.ts';

describe('migrations', () => {
  let database: Awaited<ReturnType<typeof emptyDatabase>>;
  beforeAll(async () => {
    database = await emptyDatabase();
  });
  afterAll(async () => {
    await database.drop();
  });

  async function tables(): Promise<string[]> {
    const result = await database.pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
    );
    return result.rows.map((r) => r.table_name);
  }

  it('collect every module\'s migrations and apply them in timestamp order', async () => {
    const ran = await migrate(database.url);
    expect(ran).toEqual([
      '20261213120000_users_and_app_roles',
      '20261213120100_groups_and_memberships',
      '20261213150000_audit_events',
      '20261213170000_sign_in',
      '20261213190000_invitations',
      '20261213200000_one_invitation_per_group',
      '20261213210000_passkeys',
      '20261213220000_books',
      '20261213230000_book_finish',
      '20261214090000_reactions',
      '20261214100000_book_pin',
      '20261214110000_photos',
      '20261215100000_notifications',
      '20261220190000_book_page',
      '20261220200000_comments',
      '20261220210000_comment_mentions',
      '20261220220000_comment_notifications',
      '20261220230000_board_seen',
      '20261220240000_milestone_entries',
      '20261221090000_spanish',
      '20261222120000_book_pages',
      '20261222180000_reading_list',
      '20261222190000_reading_list_order',
      '20261222200000_icelandic',
      '20261222210000_cover_photos',
    ]);
    expect(await tables()).toEqual([
      'app_roles',
      'audit_events',
      'auth_accounts',
      'auth_verifications',
      'board_seen',
      'book_details',
      'books',
      'comment_mentions',
      'comment_reactions',
      'comments',
      'cover_photos',
      'group_roles',
      'groups',
      'invitations',
      'memberships',
      'notification_settings',
      'passkeys',
      'photos',
      'push_subscriptions',
      'reactions',
      'reading_list',
      'schema_migrations',
      'sessions',
      'user_app_roles',
      'users',
    ]);
  });

  it('do nothing when there is nothing new', async () => {
    expect(await migrate(database.url)).toEqual([]);
  });

  it('can be rolled back completely and applied again', async () => {
    const down = await migrate(database.url, 'down', 100);
    expect(down).toHaveLength(25);
    expect(await tables()).toEqual(['schema_migrations']);
    expect(await migrate(database.url)).toHaveLength(25);
  });
});
