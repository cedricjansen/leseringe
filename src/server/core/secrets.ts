import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Reads a secret (NFR-CFG-004). On the server, systemd decrypts it into $CREDENTIALS_DIRECTORY for
 * this service only (npm run secrets). In development it may come from an environment variable.
 */
export function readSecret(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dir = env['CREDENTIALS_DIRECTORY'];
  if (dir) {
    try {
      return readFileSync(join(dir, name), 'utf8');
    } catch {
      // Not provided as a credential.
    }
  }
  return env[name];
}
