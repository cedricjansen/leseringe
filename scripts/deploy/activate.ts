import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { createGzip } from 'node:zlib';

/**
 * Runs on the server. Activates an unpacked release (NFR-DEP-001, NFR-DEP-003, NFR-DEP-004):
 * dump the database, migrate, switch "current", restart, check health and version; if the check
 * fails, switch back to the previous release and restart it. Migrations must keep the previous
 * release working (add first, remove in a later release), so going back needs no restore.
 */

export interface Steps {
  dump(file: string): Promise<void>;
  migrate(releaseDir: string): Promise<void>;
  restart(): Promise<void>;
  /** True when the running app is healthy and reports this version. */
  check(version: string): Promise<boolean>;
  log(message: string): void;
}

export interface ActivateOptions {
  /** Folder with releases/, dumps/ and the "current" link. */
  readonly base: string;
  /** Folder name of the release under releases/. */
  readonly release: string;
  readonly keepReleases: number;
  readonly keepDumps: number;
  readonly steps: Steps;
}

export type Outcome =
  | { readonly status: 'active'; readonly version: string }
  | { readonly status: 'rolled-back'; readonly version: string; readonly restored: string }
  | { readonly status: 'failed'; readonly version: string; readonly reason: string };

export function releaseVersion(releaseDir: string): string {
  const info = JSON.parse(readFileSync(join(releaseDir, 'dist', 'build-info.json'), 'utf8')) as { version: string };
  if (!/^\d+\.\d+\.\d+-[0-9a-f]{7}$/.test(info.version)) throw new Error(`Invalid version in ${releaseDir}.`);
  return info.version;
}

function currentRelease(base: string): string | undefined {
  const link = join(base, 'current');
  try {
    return basename(readlinkSync(link).replace(/[\\/]+$/, ''));
  } catch {
    return undefined;
  }
}

/** Points "current" at a release, replacing the link in one step where the system allows it. */
export function pointCurrentAt(base: string, release: string): void {
  const link = join(base, 'current');
  const next = join(base, 'current.next');
  rmSync(next, { force: true, recursive: false });
  symlinkSync(join(base, 'releases', release), next, 'junction');
  try {
    renameSync(next, link);
  } catch {
    rmSync(link, { force: true });
    renameSync(next, link);
  }
}

function prune(dir: string, keep: number, protect: readonly string[]): void {
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir)
    .filter((name) => !name.startsWith('.') && !protect.includes(name))
    .map((name) => ({ name, time: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time || b.name.localeCompare(a.name));
  for (const entry of entries.slice(Math.max(0, keep - protect.length))) rmSync(join(dir, entry.name), { recursive: true, force: true });
}

export async function activate(options: ActivateOptions): Promise<Outcome> {
  const { base, release, steps } = options;
  const releaseDir = join(base, 'releases', release);
  const version = releaseVersion(releaseDir);
  const lock = join(base, 'deploy.lock');
  try {
    mkdirSync(lock);
  } catch {
    return { status: 'failed', version, reason: `Another deployment is running (remove ${lock} if it is not).` };
  }
  try {
    const previous = currentRelease(base);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    mkdirSync(join(base, 'dumps'), { recursive: true });
    const dumpFile = join(base, 'dumps', `${stamp}_before_${version}.sql.gz`);
    steps.log(`Dumping the database to ${basename(dumpFile)}`);
    await steps.dump(dumpFile);
    steps.log('Migrating');
    await steps.migrate(releaseDir);
    steps.log(`Activating ${version}`);
    pointCurrentAt(base, release);
    await steps.restart();
    if (await steps.check(version)) {
      prune(join(base, 'releases'), options.keepReleases, [release, ...(previous && previous !== release ? [previous] : [])]);
      prune(join(base, 'dumps'), options.keepDumps, []);
      return { status: 'active', version };
    }
    if (!previous || previous === release) {
      return { status: 'failed', version, reason: 'The health or version check failed and there is no previous release.' };
    }
    const restored = releaseVersion(join(base, 'releases', previous));
    steps.log(`The check failed: going back to ${restored}`);
    pointCurrentAt(base, previous);
    await steps.restart();
    if (!(await steps.check(restored))) {
      return { status: 'failed', version, reason: `The check failed, and ${restored} did not come back healthy either.` };
    }
    return { status: 'rolled-back', version, restored };
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

function runCommand(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${String(code)}`))));
  });
}

/** pg_dump with the exclusions Uberspace needs for its PostGIS objects; readable only by the owner. */
async function pgDump(database: string, file: string): Promise<void> {
  const child = spawn(
    'pg_dump',
    [
      '--clean', '--if-exists', '--no-owner', '--no-privileges',
      '--exclude-table=public.spatial_ref_sys',
      '--exclude-schema=tiger', '--exclude-schema=tiger_data', '--exclude-schema=topology',
      '--exclude-extension=postgis', '--exclude-extension=postgis_topology',
      '--exclude-extension=postgis_tiger_geocoder', '--exclude-extension=fuzzystrmatch',
      database,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', resolve);
  });
  await pipeline(child.stdout, createGzip(), createWriteStream(file, { mode: 0o600 }));
  if ((await exited) !== 0) throw new Error('pg_dump failed.');
}

async function checkApp(port: number, version: string): Promise<boolean> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const health = await fetch(`http://127.0.0.1:${String(port)}/api/system/health`);
      const info = await fetch(`http://127.0.0.1:${String(port)}/api/system/info`);
      if (health.ok && info.ok && ((await info.json()) as { version?: string }).version === version) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      release: { type: 'string' },
      service: { type: 'string' },
      port: { type: 'string' },
      database: { type: 'string' },
      'keep-releases': { type: 'string' },
      'keep-dumps': { type: 'string' },
    },
  });
  const { base, release, service, port, database } = values;
  if (!base || !release || !service || !port || !database) {
    console.error('Usage: activate.ts --base --release --service --port --database [--keep-releases] [--keep-dumps]');
    process.exit(2);
  }
  const databaseUrl = `postgres://${userInfo().username}@localhost:5432/${database}`;
  const outcome = await activate({
    base,
    release,
    keepReleases: Number(values['keep-releases'] ?? '5'),
    keepDumps: Number(values['keep-dumps'] ?? '14'),
    steps: {
      dump: (file) => pgDump(database, file),
      migrate: (dir) => runCommand(process.execPath, ['scripts/db-migrate.ts'], { cwd: dir, env: { ...process.env, DATABASE_URL: databaseUrl } }),
      restart: () => runCommand('systemctl', ['--user', 'restart', service]),
      check: (version) => checkApp(Number(port), version),
      log: (message) => console.log(message),
    },
  });
  if (outcome.status === 'active') {
    console.log(`${outcome.version} is live.`);
  } else if (outcome.status === 'rolled-back') {
    console.error(`${outcome.version} failed its check. ${outcome.restored} is running again.`);
    process.exit(1);
  } else {
    console.error(`${outcome.version} failed: ${outcome.reason}`);
    process.exit(1);
  }
}
