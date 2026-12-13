import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import nodemailer from 'nodemailer';

/**
 * The nightly backup of one target (NFR-SEC-014, NFR-SEC-017), run by a systemd timer on the
 * server:
 *
 * 1. dump the database (custom format, without Uberspace's PostGIS objects) and encrypt it with
 *    gpg (AES-256) under BACKUP_KEY, a random secret systemd decrypts only for this job;
 * 2. restore that file into the target's separate restore database and compare it with the live
 *    one: same tables, same migrations, no table empty that has rows; then empty the restore
 *    database again, so no unencrypted copy stays on disk;
 * 3. keep the newest `keep` backups.
 *
 * Fails (exit 1) on any error; systemd then runs the alert (`backup.ts alert`), which mails the
 * address in the ALERT_EMAIL secret. When it succeeds and `--target` is given, it mails that
 * address a short report (NFR-SEC-023). Logs and mails hold only file names, sizes and counts.
 *
 *   node scripts/backup.ts run --database jansence --restore-database jansence_restore --dir ~/…/backups --keep 14 [--target production]
 *   node scripts/backup.ts alert --target production
 */

/** The table names and row counts of a database, and its applied migrations. */
export interface Shape {
  readonly tables: Readonly<Record<string, number>>;
  readonly migrations: readonly string[];
}

export interface BackupSteps {
  /** Writes the encrypted dump of `database` to `file`. */
  dumpEncrypted(database: string, file: string): Promise<void>;
  /** Decrypts `file` and restores it into `database`, replacing what is there. */
  restoreEncrypted(file: string, database: string): Promise<void>;
  shape(database: string): Promise<Shape>;
  /** Removes all app tables from the restore database. */
  empty(database: string): Promise<void>;
  log(message: string): void;
}

export interface BackupOptions {
  readonly database: string;
  readonly restoreDatabase: string;
  readonly dir: string;
  readonly keep: number;
  readonly now?: Date;
}

/** What one successful backup did. */
export interface BackupReport {
  readonly file: string;
  readonly bytes: number;
  readonly tables: number;
  readonly rows: number;
  readonly migrations: number;
  /** Backups on disk after older ones were removed. */
  readonly kept: number;
  readonly removed: number;
}

const BACKUP = /^\d{8}T\d{6}Z\.dump\.gpg$/;

/** What makes a restored database differ from the live one; empty when it is complete. */
export function compareShapes(live: Shape, restored: Shape): string[] {
  const problems: string[] = [];
  const liveTables = Object.keys(live.tables).sort();
  const restoredTables = Object.keys(restored.tables).sort();
  const missing = liveTables.filter((t) => !(t in restored.tables));
  const extra = restoredTables.filter((t) => !(t in live.tables));
  if (missing.length > 0) problems.push(`tables missing after restore: ${missing.join(', ')}`);
  if (extra.length > 0) problems.push(`unexpected tables after restore: ${extra.join(', ')}`);
  if (live.migrations.join('\n') !== restored.migrations.join('\n')) problems.push('migrations differ after restore');
  // Rows come and go while the job runs, so counts may differ a little; a table with rows that
  // comes back empty means the data is not in the backup.
  const emptied = liveTables.filter((t) => (live.tables[t] ?? 0) > 0 && restored.tables[t] === 0);
  if (emptied.length > 0) problems.push(`tables empty after restore: ${emptied.join(', ')}`);
  return problems;
}

/** Runs one backup with its restore test. Throws on any failure. */
export async function backup(options: BackupOptions, steps: BackupSteps): Promise<BackupReport> {
  if (options.restoreDatabase === options.database) throw new Error('The restore database must not be the live database.');
  const stamp = (options.now ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const name = `${stamp}.dump.gpg`;
  const file = join(options.dir, name);
  const partial = `${file}.part`;
  try {
    await steps.dumpEncrypted(options.database, partial);
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
  }
  const bytes = statSync(file).size;
  steps.log(`Backup ${name} written (${String(bytes)} bytes).`);

  let tested: { tables: number; rows: number; migrations: number };
  try {
    await steps.restoreEncrypted(file, options.restoreDatabase);
    const [live, restored] = [await steps.shape(options.database), await steps.shape(options.restoreDatabase)];
    const problems = compareShapes(live, restored);
    if (problems.length > 0) throw new Error(`Restore test of ${name} failed: ${problems.join('; ')}.`);
    const rows = Object.values(restored.tables).reduce((sum, n) => sum + n, 0);
    tested = { tables: Object.keys(restored.tables).length, rows, migrations: restored.migrations.length };
    steps.log(`Restore test passed: ${String(tested.tables)} tables, ${String(rows)} rows, ${String(tested.migrations)} migrations.`);
  } finally {
    await steps.empty(options.restoreDatabase);
  }

  const all = readdirSync(options.dir)
    .filter((f) => BACKUP.test(f))
    .sort()
    .reverse();
  const old = all.slice(Math.max(1, options.keep));
  for (const f of old) rmSync(join(options.dir, f));
  if (old.length > 0) steps.log(`Removed ${String(old.length)} older backup(s).`);
  return { file, bytes, ...tested, kept: all.length - old.length, removed: old.length };
}

/** The report mailed after a successful backup (NFR-SEC-023): counts and sizes only. */
export function reportMail(target: string, report: BackupReport): { subject: string; text: string } {
  const megabytes = (report.bytes / 1024 / 1024).toFixed(report.bytes < 10 * 1024 * 1024 ? 2 : 0);
  return {
    subject: `Leseringe: backup of ${target} done`,
    text: [
      `The nightly backup of ${target} succeeded, and so did its restore test.`,
      '',
      `  File:          ${basename(report.file)} (${megabytes} MB, encrypted)`,
      `  Restore test:  ${String(report.tables)} tables, ${String(report.rows)} rows, ${String(report.migrations)} migrations`,
      `  Kept:          ${String(report.kept)} backup(s)${report.removed > 0 ? `, ${String(report.removed)} older one(s) removed` : ''}`,
      '',
      'If this mail stops coming, the backup did not run: then check the server.',
    ].join('\n'),
  };
}

// ---- On the server: pg_dump, gpg, pg_restore and psql ----

/** Runs commands piped into each other; rejects if any of them fails. */
function pipeCommands(commands: readonly (readonly [string, readonly string[]])[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const children = commands.map(([command, args], index) =>
      spawn(command, args, { stdio: [index === 0 ? 'ignore' : 'pipe', index === commands.length - 1 ? 'ignore' : 'pipe', 'inherit'] }),
    );
    for (let i = 1; i < children.length; i++) children[i - 1]?.stdout?.pipe(children[i]?.stdin ?? process.stdout);
    let left = children.length;
    let failed = false;
    children.forEach((child, i) => {
      child.on('error', (error) => {
        failed = true;
        reject(error);
      });
      child.on('exit', (code) => {
        if (code !== 0 && !failed) {
          failed = true;
          reject(new Error(`${commands[i]?.[0] ?? '?'} exited with ${String(code)}`));
        }
        if (--left === 0 && !failed) resolve();
      });
    });
  });
}

function keyFile(): string {
  const dir = process.env['CREDENTIALS_DIRECTORY'];
  if (!dir) throw new Error('BACKUP_KEY is missing: run "npm run secrets -- generate <target> BACKUP_KEY".');
  const file = join(dir, 'BACKUP_KEY');
  if (readFileSync(file, 'utf8').trim().length < 32) throw new Error('BACKUP_KEY is too short.');
  return file;
}

/** gpg with a throw-away home: symmetric encryption needs no keyring. */
function gpgArgs(home: string, ...args: string[]): string[] {
  return ['--homedir', home, '--batch', '--yes', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-file', keyFile(), ...args];
}

async function withGpgHome<T>(work: (home: string) => Promise<T>): Promise<T> {
  const home = mkdtempSync(join(tmpdir(), 'or-gpg-'));
  try {
    return await work(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/** The same exclusions as the dump before a release: Uberspace's PostGIS objects are not ours. */
const DUMP_ARGS = [
  '--format=custom', '--no-owner', '--no-privileges',
  '--exclude-table=public.spatial_ref_sys',
  '--exclude-schema=tiger', '--exclude-schema=tiger_data', '--exclude-schema=topology',
  '--exclude-extension=postgis', '--exclude-extension=postgis_topology',
  '--exclude-extension=postgis_tiger_geocoder', '--exclude-extension=fuzzystrmatch',
];

async function psql(database: string, sql: string): Promise<string> {
  const child = spawn('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', database, '-c', sql], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => (out += chunk));
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', resolve);
  });
  if (code !== 0) throw new Error('psql failed.');
  return out;
}

/** App tables: everything in "public" but PostGIS's own table. */
const APP_TABLES = `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys' ORDER BY 1`;

export const serverSteps: BackupSteps = {
  dumpEncrypted: (database, file) =>
    withGpgHome((home) =>
      pipeCommands([
        ['pg_dump', [...DUMP_ARGS, database]],
        ['gpg', gpgArgs(home, '--symmetric', '--cipher-algo', 'AES256', '--compress-algo', 'none', '--output', file)],
      ]),
    ),
  restoreEncrypted: (file, database) =>
    withGpgHome((home) =>
      pipeCommands([
        ['gpg', gpgArgs(home, '--decrypt', file)],
        ['pg_restore', ['--no-owner', '--no-privileges', '--clean', '--if-exists', '--exit-on-error', '-d', database]],
      ]),
    ),
  async shape(database) {
    const tables: Record<string, number> = {};
    for (const table of (await psql(database, APP_TABLES)).split('\n').filter(Boolean)) {
      if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error('Unexpected table name.');
      tables[table] = Number((await psql(database, `SELECT count(*) FROM public."${table}"`)).trim());
    }
    const migrations = 'schema_migrations' in tables ? (await psql(database, 'SELECT name FROM schema_migrations ORDER BY name')).split('\n').filter(Boolean) : [];
    return { tables, migrations };
  },
  async empty(database) {
    const tables = (await psql(database, APP_TABLES)).split('\n').filter((t) => /^[a-z_][a-z0-9_]*$/.test(t));
    if (tables.length > 0) await psql(database, `DROP TABLE ${tables.map((t) => `public."${t}"`).join(', ')} CASCADE`);
  },
  log: (message) => console.log(message),
};

/** Mails the owner at the address in the ALERT_EMAIL secret, through the server's own mail system. */
async function mailOwner(subject: string, text: string): Promise<void> {
  const dir = process.env['CREDENTIALS_DIRECTORY'];
  const file = dir ? join(dir, 'ALERT_EMAIL') : '';
  const to = file && existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('ALERT_EMAIL is missing or not an address.');
  // As the app sends mail: no mail password needed.
  const transporter = nodemailer.createTransport({ sendmail: true, path: '/usr/sbin/sendmail', newline: 'unix' });
  await transporter.sendMail({ from: process.env['MAIL_FROM'] ?? 'Leseringe <noreply@leseringe.de>', to, subject, text });
}

/** Mails the owner that a target's backup failed (systemd OnFailure). */
async function alert(target: string): Promise<void> {
  await mailOwner(
    `Leseringe: backup of ${target} failed`,
    [
      `The nightly backup of ${target} or its restore test failed at ${new Date().toISOString()}.`,
      '',
      'Details on the server:',
      `  journalctl --user -u olympic-reading-${target}-backup --since today`,
      '',
      'Older backups are kept until a backup succeeds again.',
    ].join('\n'),
  );
  console.log('Alert sent.');
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      database: { type: 'string' },
      'restore-database': { type: 'string' },
      dir: { type: 'string' },
      keep: { type: 'string' },
      target: { type: 'string' },
    },
  });
  try {
    if (positionals[0] === 'run' && values.database && values['restore-database'] && values.dir) {
      const report = await backup({ database: values.database, restoreDatabase: values['restore-database'], dir: values.dir, keep: Number(values.keep ?? '14') }, serverSteps);
      if (values.target && /^[a-z]+$/.test(values.target)) {
        const { subject, text } = reportMail(values.target, report);
        // The backup itself is done; a mail that cannot go out does not undo it.
        try {
          await mailOwner(subject, text);
          console.log('Report sent.');
        } catch (error) {
          console.error(`Report not sent: ${(error as Error).message}`);
        }
      }
    } else if (positionals[0] === 'alert' && values.target && /^[a-z]+$/.test(values.target)) {
      await alert(values.target);
    } else {
      console.error('Usage: backup.ts run --database --restore-database --dir [--keep] [--target] | alert --target');
      process.exit(2);
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
