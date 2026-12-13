import { renderBackupUnits, renderUnit } from './unit.ts';
import { ssh, sh } from './ssh.ts';
import type { Target } from './targets.ts';

/** Names of the target's encrypted secrets on the server. */
export function listSecrets(target: Target): string[] {
  const out = ssh(target, `cd ~/${sh(target.credentials)} 2>/dev/null && ls -1 -- *.cred 2>/dev/null || true`, { capture: true });
  return out
    .split('\n')
    .map((line) => line.trim().replace(/\.cred$/, ''))
    .filter(Boolean);
}

/** Writes one systemd file through stdin, so its content never appears in a command line. */
function writeFile(target: Target, name: string, content: string): void {
  if (!/^[a-z0-9.-]+$/.test(name)) throw new Error(`Invalid unit file name "${name}".`);
  const file = `~/.config/systemd/user/${name}`;
  ssh(target, `set -eu; mkdir -p ~/.config/systemd/user; cat > ${file}.tmp; mv ${file}.tmp ${file}`, { input: content });
}

/**
 * Writes the service, backup and alert files for the current set of secrets, reloads systemd
 * and enables the service and, once BACKUP_KEY exists, the nightly backup.
 */
export function writeUnit(target: Target): void {
  const secrets = listSecrets(target);
  writeFile(target, `${target.service}.service`, renderUnit(target, secrets));
  const backup = renderBackupUnits(target, secrets);
  for (const [name, content] of Object.entries(backup.files)) writeFile(target, name, content);
  const alert = `${target.service}-backup-alert.service`;
  ssh(
    target,
    [
      'set -eu',
      `mkdir -p ~/${target.base}/backups && chmod 700 ~/${target.base}/backups`,
      ...(alert in backup.files ? [] : [`rm -f ~/.config/systemd/user/${alert}`]),
      'systemctl --user daemon-reload',
      `systemctl --user enable ${sh(target.service)} >/dev/null 2>&1`,
      // Only once the running release has the backup script; otherwise each deploy starts it.
      backup.timer ? `if [ -f ~/${target.base}/current/scripts/backup.ts ]; then systemctl --user enable --now ${sh(backup.timer)} >/dev/null 2>&1; fi` : 'true',
    ].join('\n'),
  );
}
