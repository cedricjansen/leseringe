import { hash, verify } from '@node-rs/argon2';

/**
 * FR-AUTH-003: passwords are stored only as salted Argon2id hashes, with the parameters OWASP
 * recommends (19 MiB memory, 2 passes, 1 lane). Argon2id is the library's default algorithm.
 */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export const PASSWORD = { min: 12, max: 128 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
  try {
    return await verify(data.hash, data.password);
  } catch {
    return false;
  }
}
