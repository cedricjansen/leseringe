import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../../tests/db.ts';
import { appRolesOf, createUser, findUser, grantAppRole, revokeAppRole, usersWithAppRole } from './users.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  database = await testDatabase();
});
afterAll(async () => {
  await database.drop();
});

describe('users', () => {
  it('get a random ID and keep their display name', async () => {
    const user = await createUser(database.pool, { displayName: 'Anna' });
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await findUser(database.pool, user.id)).toEqual(user);
  });

  it.each(['', '   ', ' Anna', 'x'.repeat(41)])('refuse the display name %j', async (displayName) => {
    await expect(createUser(database.pool, { displayName })).rejects.toThrow(/check constraint/);
  });
});

describe('FR-RBAC-004: roles are data, so more admins need no code change', () => {
  it('grants app admin to several users and revokes it', async () => {
    const a = await createUser(database.pool, { displayName: 'A' });
    const b = await createUser(database.pool, { displayName: 'B' });
    await grantAppRole(database.pool, a.id, 'app_admin');
    await grantAppRole(database.pool, b.id, 'app_admin', a.id);
    await grantAppRole(database.pool, b.id, 'app_admin', a.id);
    expect(await usersWithAppRole(database.pool, 'app_admin')).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(await appRolesOf(database.pool, b.id)).toEqual(['app_admin']);
    await revokeAppRole(database.pool, b.id, 'app_admin');
    expect(await appRolesOf(database.pool, b.id)).toEqual([]);
  });

  it('refuses a role that does not exist', async () => {
    const user = await createUser(database.pool, { displayName: 'C' });
    await expect(grantAppRole(database.pool, user.id, 'superuser')).rejects.toThrow(/foreign key/);
  });

  it('accepts a new role once it is added as a row', async () => {
    const user = await createUser(database.pool, { displayName: 'D' });
    await database.pool.query("INSERT INTO app_roles (name) VALUES ('support')");
    await grantAppRole(database.pool, user.id, 'support');
    expect(await appRolesOf(database.pool, user.id)).toEqual(['support']);
  });

  it('has no user IDs in the role definitions', async () => {
    const columns = await database.pool.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'app_roles'",
    );
    expect(columns.rows.map((c) => c.column_name)).toEqual(['name']);
  });
});

describe('NFR-SEC-005: values are passed as parameters', () => {
  it('stores SQL in a value as plain text', async () => {
    const displayName = "x'); DROP TABLE users; --";
    const user = await createUser(database.pool, { displayName });
    expect((await findUser(database.pool, user.id))?.displayName).toBe(displayName);
    expect(await findUser(database.pool, "' OR '1'='1")).toBeUndefined();
  });
});
