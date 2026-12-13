import { renderUnit } from './unit.ts';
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

/** Writes the service file for the current set of secrets and reloads systemd. */
export function writeUnit(target: Target): void {
  const unit = renderUnit(target, listSecrets(target));
  const file = `~/.config/systemd/user/${target.service}.service`;
  ssh(target, `set -eu; mkdir -p ~/.config/systemd/user; cat > ${file}.tmp; mv ${file}.tmp ${file}; systemctl --user daemon-reload; systemctl --user enable ${sh(target.service)} >/dev/null 2>&1`, {
    input: unit,
  });
}
