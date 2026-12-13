import type { Target } from './targets.ts';

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

/** Secrets only the backup jobs get; the app never sees them (least privilege). */
export const BACKUP_SECRETS = ['BACKUP_KEY', 'ALERT_EMAIL'] as const;
const backupOnly = (name: string) => (BACKUP_SECRETS as readonly string[]).includes(name);

function checkNames(secrets: readonly string[]): void {
  for (const name of secrets) {
    if (!SECRET_NAME.test(name)) throw new Error(`Invalid secret name "${name}".`);
  }
}

/**
 * The systemd user service of a target. Each secret is an encrypted credential that systemd
 * decrypts only for this service, into $CREDENTIALS_DIRECTORY (never an environment variable).
 */
export function renderUnit(target: Target, secrets: readonly string[]): string {
  checkNames(secrets);
  const lines = [
    '# Written by npm run deploy:setup / npm run secrets. Changes here are overwritten.',
    '[Unit]',
    `Description=Leseringe (${target.name})`,
    'After=network-online.target',
    '',
    '[Service]',
    'Type=simple',
    `WorkingDirectory=%h/${target.base}/current`,
    'ExecStart=/usr/bin/node src/server/main.ts',
    'Environment=NODE_ENV=production',
    // Settings that differ per environment: config/app.<name>.yaml.
    `Environment=APP_ENV=${target.name}`,
    'Environment=HOST=0.0.0.0',
    // Requests arrive through one Uberspace proxy, which adds the client address.
    'Environment=TRUSTED_PROXIES=1',
    `Environment=PORT=${String(target.port)}`,
    `Environment=DATABASE_URL=postgres://${target.user}@localhost:5432/${target.database}`,
    ...secrets.filter((name) => !backupOnly(name)).map((name) => `LoadCredentialEncrypted=${name}:%h/${target.credentials}/${name}.cred`),
    'Restart=on-failure',
    'RestartSec=2',
    'UMask=0077',
    'NoNewPrivileges=yes',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ];
  return lines.join('\n');
}

export interface BackupUnits {
  /** File name (in ~/.config/systemd/user) to content. */
  readonly files: Readonly<Record<string, string>>;
  /** The timer to enable; none until BACKUP_KEY exists. */
  readonly timer: string | null;
}

/**
 * NFR-SEC-014, NFR-SEC-017: the nightly backup with its restore test (scripts/backup.ts), its
 * timer, and the owner's mails (only once ALERT_EMAIL exists): a report when it succeeds, an
 * alert when it fails (NFR-SEC-023).
 */
export function renderBackupUnits(target: Target, secrets: readonly string[]): BackupUnits {
  checkNames(secrets);
  const name = `${target.service}-backup`;
  const credential = (secret: string) => `LoadCredentialEncrypted=${secret}:%h/${target.credentials}/${secret}.cred`;
  const alert = secrets.includes('ALERT_EMAIL');
  const common = ['UMask=0077', 'NoNewPrivileges=yes'];
  const files: Record<string, string> = {
    [`${name}.service`]: [
      '# Written by npm run deploy:setup / npm run secrets. Changes here are overwritten.',
      '[Unit]',
      `Description=Leseringe backup and restore test (${target.name})`,
      ...(alert ? [`OnFailure=${name}-alert.service`] : []),
      '',
      '[Service]',
      'Type=oneshot',
      `WorkingDirectory=%h/${target.base}/current`,
      [
        'ExecStart=/usr/bin/node scripts/backup.ts run',
        `--database ${target.database}`,
        `--restore-database ${target.restoreDatabase}`,
        `--dir %h/${target.base}/backups`,
        `--keep ${String(target.keepBackups)}`,
        ...(alert ? [`--target ${target.name}`] : []),
      ].join(' '),
      credential('BACKUP_KEY'),
      ...(alert ? [credential('ALERT_EMAIL')] : []),
      'Nice=10',
      ...common,
      '',
    ].join('\n'),
    [`${name}.timer`]: [
      '# Written by npm run deploy:setup / npm run secrets. Changes here are overwritten.',
      '[Unit]',
      `Description=Nightly backup of Leseringe (${target.name})`,
      '',
      '[Timer]',
      `OnCalendar=*-*-* ${target.backupAt}:00 Europe/Berlin`,
      'RandomizedDelaySec=10m',
      // A night the server was down is caught up after it starts.
      'Persistent=true',
      '',
      '[Install]',
      'WantedBy=timers.target',
      '',
    ].join('\n'),
  };
  if (alert) {
    files[`${name}-alert.service`] = [
      '# Written by npm run deploy:setup / npm run secrets. Changes here are overwritten.',
      '[Unit]',
      `Description=Mail that the backup of Leseringe (${target.name}) failed`,
      '',
      '[Service]',
      'Type=oneshot',
      `WorkingDirectory=%h/${target.base}/current`,
      `ExecStart=/usr/bin/node scripts/backup.ts alert --target ${target.name}`,
      credential('ALERT_EMAIL'),
      ...common,
      '',
    ].join('\n');
  }
  return { files, timer: secrets.includes('BACKUP_KEY') ? `${name}.timer` : null };
}
