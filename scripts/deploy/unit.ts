import type { Target } from './targets.ts';

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

/**
 * The systemd user service of a target. Each secret is an encrypted credential that systemd
 * decrypts only for this service, into $CREDENTIALS_DIRECTORY (never an environment variable).
 */
export function renderUnit(target: Target, secrets: readonly string[]): string {
  for (const name of secrets) {
    if (!SECRET_NAME.test(name)) throw new Error(`Invalid secret name "${name}".`);
  }
  const lines = [
    '# Written by npm run deploy:setup / npm run secrets. Changes here are overwritten.',
    '[Unit]',
    `Description=Olympic Reading (${target.name})`,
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
    ...secrets.map((name) => `LoadCredentialEncrypted=${name}:%h/${target.credentials}/${name}.cred`),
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
