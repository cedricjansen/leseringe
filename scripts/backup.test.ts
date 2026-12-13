import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backup, compareShapes, reportMail, type BackupSteps, type Shape } from './backup.ts';

const shape: Shape = { tables: { users: 3, books: 5, reactions: 0, schema_migrations: 2 }, migrations: ['a', 'b'] };

function fakeSteps(restored: Shape, calls: string[] = []): BackupSteps {
  return {
    dumpEncrypted: async (database, file) => {
      calls.push(`dump ${database}`);
      writeFileSync(file, 'encrypted');
    },
    restoreEncrypted: async (_file, database) => void calls.push(`restore ${database}`),
    shape: async (database) => (database === 'live' ? shape : restored),
    empty: async (database) => void calls.push(`empty ${database}`),
    log: () => undefined,
  };
}

describe('NFR-SEC-014: a daily backup, and its restore is tested each time', () => {
  it('dumps, restores into the separate database, compares, empties it and keeps the newest backups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-'));
    for (const old of ['20270101T023000Z', '20270102T023000Z', '20270103T023000Z']) writeFileSync(join(dir, `${old}.dump.gpg`), 'x');
    writeFileSync(join(dir, 'notes.txt'), 'kept');
    const calls: string[] = [];
    const report = await backup({ database: 'live', restoreDatabase: 'live_restore', dir, keep: 2, now: new Date('2027-01-04T02:30:00.123Z') }, fakeSteps(shape, calls));
    expect(report).toEqual({ file: join(dir, '20270104T023000Z.dump.gpg'), bytes: 9, tables: 4, rows: 10, migrations: 2, kept: 2, removed: 2 });
    expect(calls).toEqual(['dump live', 'restore live_restore', 'empty live_restore']);
    expect(readdirSync(dir).sort()).toEqual(['20270103T023000Z.dump.gpg', '20270104T023000Z.dump.gpg', 'notes.txt']);
  });

  it('fails when the restore is incomplete, still empties the restore database and removes no older backup', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-'));
    writeFileSync(join(dir, '20270101T023000Z.dump.gpg'), 'x');
    const calls: string[] = [];
    const broken: Shape = { tables: { users: 0, books: 5, schema_migrations: 2 }, migrations: ['a', 'b'] };
    await expect(backup({ database: 'live', restoreDatabase: 'live_restore', dir, keep: 1 }, fakeSteps(broken, calls))).rejects.toThrow(
      /tables missing after restore: reactions; tables empty after restore: users/,
    );
    expect(calls.at(-1)).toBe('empty live_restore');
    expect(existsSync(join(dir, '20270101T023000Z.dump.gpg'))).toBe(true);
  });

  it('leaves no half-written file when the dump fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-'));
    const steps = { ...fakeSteps(shape), dumpEncrypted: async (_db: string, file: string) => {
      writeFileSync(file, 'half');
      throw new Error('pg_dump exited with 1');
    } };
    await expect(backup({ database: 'live', restoreDatabase: 'live_restore', dir, keep: 3 }, steps)).rejects.toThrow('pg_dump');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('never restores into the live database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-'));
    await expect(backup({ database: 'live', restoreDatabase: 'live', dir, keep: 3 }, fakeSteps(shape))).rejects.toThrow(/must not be the live/);
  });
});

describe('NFR-SEC-023: the owner hears of every successful backup', () => {
  it('reports file, size, the restore test and how many are kept, without personal data', () => {
    const { subject, text } = reportMail('production', {
      file: '/home/x/backups/20270104T023000Z.dump.gpg',
      bytes: 3 * 1024 * 1024,
      tables: 15,
      rows: 154,
      migrations: 10,
      kept: 14,
      removed: 1,
    });
    expect(subject).toBe('Leseringe: backup of production done');
    expect(text).toContain('20270104T023000Z.dump.gpg (3.00 MB, encrypted)');
    expect(text).toContain('15 tables, 154 rows, 10 migrations');
    expect(text).toContain('14 backup(s), 1 older one(s) removed');
    expect(text).not.toContain('/home/');
  });
});

describe('NFR-SEC-014: what counts as a complete restore', () => {
  it('accepts the same tables and migrations, with counts that moved a little', () => {
    expect(compareShapes(shape, { ...shape, tables: { ...shape.tables, books: 6 } })).toEqual([]);
  });
  it('names missing or extra tables, other migrations and emptied tables', () => {
    expect(compareShapes(shape, { tables: { users: 0, books: 5, extra: 1, schema_migrations: 1 }, migrations: ['a'] })).toEqual([
      'tables missing after restore: reactions',
      'unexpected tables after restore: extra',
      'migrations differ after restore',
      'tables empty after restore: users',
    ]);
  });
});
