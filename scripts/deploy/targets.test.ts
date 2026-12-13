import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sshOptions } from './ssh.ts';
import { loadTarget, parseDeployConfig, root, targetFrom } from './targets.ts';
import { renderBackupUnits, renderUnit } from './unit.ts';

const config = parseDeployConfig(`
host: example.host
user: alice
knownHosts: deploy/known_hosts
targets:
  production: { domain: app.example.com, port: 3100, database: alice, keepReleases: 5, keepDumps: 14, keepBackups: 14, backupAt: '03:30' }
  staging: { domain: staging.example.com, port: 3101, database: alice_staging, keepReleases: 3, keepDumps: 5, keepBackups: 5, backupAt: '04:15' }
`);

describe('NFR-DEP-005: dedicated key, verified host key, no secrets in the repository', () => {
  it('connects only with the pinned host key, never with a password', () => {
    const options = sshOptions(targetFrom(config, 'production')).join(' ');
    expect(options).toContain('StrictHostKeyChecking=yes');
    expect(options).toMatch(/UserKnownHostsFile=\S+known_hosts/);
    expect(options).toMatch(/GlobalKnownHostsFile=\S+known_hosts/);
    expect(options).toContain('BatchMode=yes');
    expect(options).toContain('PasswordAuthentication=no');
    expect(options).not.toMatch(/StrictHostKeyChecking=(no|accept-new)/);
    expect(options).not.toMatch(/-i |IdentityFile/);
  });

  it('pins the host key of the real server', () => {
    const lines = readFileSync(join(root, 'deploy', 'known_hosts'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^kore\.uberspace\.de ssh-ed25519 AAAA[0-9A-Za-z+/]+=*$/);
  });

  it('keeps passwords out of the deploy settings and the service', () => {
    const settings = readFileSync(join(root, 'config', 'deploy.yaml'), 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    expect(settings).not.toMatch(/password|secret:|token|BEGIN/i);
    const unit = renderUnit(targetFrom(config, 'production'), ['AUTH_SECRET']);
    expect(unit).toContain('Environment=DATABASE_URL=postgres://alice@localhost:5432/alice\n');
    expect(unit).toContain('LoadCredentialEncrypted=AUTH_SECRET:%h/.config/olympic-reading/production/credentials/AUTH_SECRET.cred');
    expect(unit).not.toMatch(/Environment=AUTH_SECRET/);
  });

  it('refuses invalid secret names in the service file', () => {
    expect(() => renderUnit(targetFrom(config, 'production'), ['x; rm -rf ~'])).toThrow(/Invalid secret name/);
  });
});

describe('NFR-DEP-006: staging has its own service, database, address and keys', () => {
  it('separates staging from production', () => {
    const production = targetFrom(config, 'production');
    const staging = targetFrom(config, 'staging');
    for (const key of ['service', 'database', 'domain', 'port', 'base', 'credentials', 'restoreDatabase'] as const) {
      expect(staging[key]).not.toBe(production[key]);
    }
    const unit = renderUnit(staging, ['AUTH_SECRET']);
    expect(unit).toContain('alice_staging');
    expect(unit).toContain('/staging/credentials/');
    expect(unit.replace('NODE_ENV=production', '')).not.toMatch(/production/);
  });

  it('refuses a configuration where staging shares production\'s database', () => {
    expect(() =>
      parseDeployConfig(`
host: h
user: u
knownHosts: k
targets:
  production: { domain: a.example.com, port: 3100, database: u, keepReleases: 5, keepDumps: 1, keepBackups: 3, backupAt: '03:00' }
  staging: { domain: b.example.com, port: 3101, database: u, keepReleases: 5, keepDumps: 1, keepBackups: 3, backupAt: '03:00' }
`),
    ).toThrow(/must not share its database/);
  });

  it('listens on 0.0.0.0 as Uberspace web backends need', () => {
    expect(renderUnit(targetFrom(config, 'staging'), [])).toContain('Environment=HOST=0.0.0.0');
  });

  it('accepts the committed config/deploy.yaml', () => {
    expect(loadTarget('production').service).toBe('olympic-reading-production');
  });
});

describe('NFR-CFG-001: a release carries the configuration of every target', () => {
  it('packs each target\'s overrides and the mail texts, and the unit selects them', async () => {
    const { PACKAGE_CONTENTS } = await import('./package.ts');
    for (const name of ['production', 'staging']) {
      expect(PACKAGE_CONTENTS).toContain(`config/app.${name}.yaml`);
      expect(renderUnit(loadTarget(name), [])).toContain(`Environment=APP_ENV=${name}`);
    }
    expect(PACKAGE_CONTENTS).toContain('config/mail');
    // FR-RBAC-003: npm run invite:admin runs it on the server.
    expect(PACKAGE_CONTENTS).toContain('scripts/invite-admin.ts');
    expect(PACKAGE_CONTENTS.filter((p) => /development|test/.test(p))).toEqual([]);
  });
});

describe('NFR-SEC-014, NFR-SEC-017: a nightly encrypted backup with a restore test, and a mail when it fails', () => {
  const production = targetFrom(config, 'production');

  it('runs the backup each night into its own folder, restoring into a separate database', () => {
    const { files, timer } = renderBackupUnits(production, ['AUTH_SECRET', 'BACKUP_KEY']);
    const service = files['olympic-reading-production-backup.service'] ?? '';
    expect(service).toContain(
      'ExecStart=/usr/bin/node scripts/backup.ts run --database alice --restore-database alice_restore --dir %h/olympic-reading/production/backups --keep 14',
    );
    expect(service).toContain('LoadCredentialEncrypted=BACKUP_KEY:%h/.config/olympic-reading/production/credentials/BACKUP_KEY.cred');
    // The backup job gets only its own key, not the app's secrets.
    expect(service).not.toContain('AUTH_SECRET');
    expect(files['olympic-reading-production-backup.timer']).toContain('OnCalendar=*-*-* 03:30:00 Europe/Berlin');
    expect(files['olympic-reading-production-backup.timer']).toContain('Persistent=true');
    expect(timer).toBe('olympic-reading-production-backup.timer');
  });

  it('keeps the backup key and the alert address away from the app', () => {
    const unit = renderUnit(production, ['AUTH_SECRET', 'BACKUP_KEY', 'ALERT_EMAIL']);
    expect(unit).toContain('AUTH_SECRET.cred');
    expect(unit).not.toMatch(/BACKUP_KEY|ALERT_EMAIL/);
  });

  it('mails only once an alert address exists, and starts the timer only once the key exists', () => {
    const without = renderBackupUnits(production, []);
    expect(without.timer).toBeNull();
    expect(Object.keys(without.files)).not.toContain('olympic-reading-production-backup-alert.service');
    expect(without.files['olympic-reading-production-backup.service']).not.toContain('OnFailure');
    expect(without.files['olympic-reading-production-backup.service']).not.toContain('--target');

    const { files } = renderBackupUnits(production, ['BACKUP_KEY', 'ALERT_EMAIL']);
    expect(files['olympic-reading-production-backup.service']).toContain('OnFailure=olympic-reading-production-backup-alert.service');
    // NFR-SEC-023: the backup itself mails its report when it succeeds.
    expect(files['olympic-reading-production-backup.service']).toContain('--keep 14 --target production\n');
    expect(files['olympic-reading-production-backup.service']).toContain('LoadCredentialEncrypted=ALERT_EMAIL:');
    const alert = files['olympic-reading-production-backup-alert.service'] ?? '';
    expect(alert).toContain('ExecStart=/usr/bin/node scripts/backup.ts alert --target production');
    expect(alert).toContain('LoadCredentialEncrypted=ALERT_EMAIL:');
    expect(alert).not.toContain('BACKUP_KEY');
  });
});
