import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { gunzipSync, createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../../tests/db.ts';
import { activate, type Steps } from './activate.ts';

const root = resolve(import.meta.dirname, '..', '..');

/** A stand-in app: serves health and the version of the release it was started from. */
const SERVER = `
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
const { version } = JSON.parse(readFileSync(join(import.meta.dirname, 'dist', 'build-info.json'), 'utf8'));
const healthy = !process.argv.includes('--broken') && !readFileSync(join(import.meta.dirname, 'mode'), 'utf8').includes('broken');
createServer((req, res) => {
  if (req.url === '/api/system/health') { res.writeHead(healthy ? 200 : 500); res.end(); return; }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ version }));
}).listen(Number(process.env.PORT), '127.0.0.1');
`;

function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => done(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

function makeRelease(base: string, version: string, mode: 'ok' | 'broken'): string {
  const dir = join(base, 'releases', version);
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'build-info.json'), JSON.stringify({ version }));
  writeFileSync(join(dir, 'server.mjs'), SERVER);
  writeFileSync(join(dir, 'mode'), mode);
  return version;
}

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: ChildProcess | undefined;

beforeAll(async () => {
  database = await testDatabase();
});
afterEach(() => {
  app?.kill();
  app = undefined;
});
afterAll(async () => {
  await database.drop();
});

async function stepsFor(base: string, port: number, migrations: Record<string, string>): Promise<Steps & { log: (m: string) => void }> {
  const dbName = new URL(database.url).pathname.slice(1);
  return {
    async dump(file) {
      const child = spawn('docker', ['compose', 'exec', '-T', 'db', 'pg_dump', '-U', 'postgres', '--clean', '--if-exists', dbName], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      await pipeline(child.stdout, createGzip(), createWriteStream(file));
    },
    async migrate(dir) {
      const sql = migrations[basename(dir)];
      if (sql) await database.pool.query(sql);
    },
    async restart() {
      app?.kill();
      await new Promise((r) => setTimeout(r, 200));
      app = spawn(process.execPath, [join(base, 'current', 'server.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
    },
    async check(version) {
      for (let i = 0; i < 50; i++) {
        try {
          const health = await fetch(`http://127.0.0.1:${String(port)}/api/system/health`);
          const info = (await (await fetch(`http://127.0.0.1:${String(port)}/api/system/info`)).json()) as { version: string };
          if (health.ok && info.version === version) return true;
          if (!health.ok) return false;
        } catch {
          // Starting.
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    },
    log: () => undefined,
  };
}

const current = (base: string) => basename(readlinkSync(join(base, 'current')).replace(/[\\/]+$/, ''));

describe('NFR-DEP-003 / NFR-DEP-004: a failed deployment leaves the previous release running', () => {
  it('dumps, migrates and activates a healthy release', async () => {
    const base = mkdtempSync(join(tmpdir(), 'or-deploy-'));
    const port = await freePort();
    const steps = await stepsFor(base, port, { '1.0.0-aaaaaaa': 'CREATE TABLE notes (id int)' });
    makeRelease(base, '1.0.0-aaaaaaa', 'ok');
    const outcome = await activate({ base, release: '1.0.0-aaaaaaa', keepReleases: 3, keepDumps: 5, steps });
    expect(outcome).toEqual({ status: 'active', version: '1.0.0-aaaaaaa' });
    expect(current(base)).toBe('1.0.0-aaaaaaa');
    expect(readdirSync(join(base, 'dumps'))).toHaveLength(1);
  });

  it('restores the previous release after a migration when the new one fails its check', async () => {
    const base = mkdtempSync(join(tmpdir(), 'or-deploy-'));
    const port = await freePort();
    const steps = await stepsFor(base, port, {
      '1.0.0-aaaaaaa': 'CREATE TABLE examples (id int PRIMARY KEY)',
      '1.1.0-bbbbbbb': 'ALTER TABLE examples ADD COLUMN remark text',
    });
    makeRelease(base, '1.0.0-aaaaaaa', 'ok');
    await activate({ base, release: '1.0.0-aaaaaaa', keepReleases: 3, keepDumps: 5, steps });
    await database.pool.query('INSERT INTO examples (id) VALUES (1)');

    makeRelease(base, '1.1.0-bbbbbbb', 'broken');
    const outcome = await activate({ base, release: '1.1.0-bbbbbbb', keepReleases: 3, keepDumps: 5, steps });

    expect(outcome).toEqual({ status: 'rolled-back', version: '1.1.0-bbbbbbb', restored: '1.0.0-aaaaaaa' });
    expect(current(base)).toBe('1.0.0-aaaaaaa');
    expect(await steps.check('1.0.0-aaaaaaa')).toBe(true);
    // The migration stays (it keeps the previous release working); the data is intact.
    const columns = await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'examples' ORDER BY 1");
    expect(columns.rows.map((r: { column_name: string }) => r.column_name)).toEqual(['id', 'remark']);
    expect((await database.pool.query('SELECT id FROM examples')).rows).toEqual([{ id: 1 }]);
    // The dump was taken before the migration.
    const dumps = readdirSync(join(base, 'dumps')).sort();
    expect(dumps).toHaveLength(2);
    const dump = gunzipSync(readFileSync(join(base, 'dumps', dumps[1] ?? ''))).toString('utf8');
    expect(dump).toMatch(/CREATE TABLE public\.examples/);
    expect(dump).not.toMatch(/remark text/);
    expect(dumps[1]).toMatch(/_before_1\.1\.0-bbbbbbb\.sql\.gz$/);
  });

  it('keeps only the newest releases, never the current or previous one', async () => {
    const base = mkdtempSync(join(tmpdir(), 'or-deploy-'));
    const port = await freePort();
    const steps = await stepsFor(base, port, {});
    const versions = ['1.0.0-aaaaaaa', '1.0.1-bbbbbbb', '1.0.2-ccccccc', '1.0.3-ddddddd'];
    for (const version of versions) {
      makeRelease(base, version, 'ok');
      expect((await activate({ base, release: version, keepReleases: 2, keepDumps: 2, steps })).status).toBe('active');
    }
    expect(readdirSync(join(base, 'releases')).sort()).toEqual(['1.0.2-ccccccc', '1.0.3-ddddddd']);
    expect(readdirSync(join(base, 'dumps'))).toHaveLength(2);
  });

  it('refuses to run twice at the same time', async () => {
    const base = mkdtempSync(join(tmpdir(), 'or-deploy-'));
    const steps = await stepsFor(base, await freePort(), {});
    makeRelease(base, '1.0.0-aaaaaaa', 'ok');
    mkdirSync(join(base, 'deploy.lock'));
    expect(await activate({ base, release: '1.0.0-aaaaaaa', keepReleases: 2, keepDumps: 2, steps })).toMatchObject({ status: 'failed' });
    expect(existsSync(join(base, 'current'))).toBe(false);
  });
});

it('the test database container has pg_dump', () => {
  expect(spawnSync('docker', ['compose', 'exec', '-T', 'db', 'pg_dump', '--version'], { cwd: root }).status).toBe(0);
});
