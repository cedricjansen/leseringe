import { createHmac } from 'node:crypto';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { z } from 'zod';

/** How email addresses are compared: Unicode-normalised, trimmed, lower case. */
export function normalizeEmail(email: string): string {
  return email.normalize('NFC').trim().toLowerCase();
}

/** An email address as typed into a form. */
export const emailInput = z
  .string()
  .max(254)
  .transform(normalizeEmail)
  .pipe(z.email().max(254));

/**
 * NFR-SEC-017: the keyed hash a user is found by, shaped as an address because Better Auth expects
 * one. The key is kept outside the database, so the hash cannot be reversed by guessing addresses.
 */
export function emailLookup(email: string, key: string): string {
  return `${createHmac('sha256', key).update(normalizeEmail(email), 'utf8').digest('hex')}@hash.invalid`;
}

/** NFR-SEC-017: the address itself, encrypted (Better Auth's XChaCha20-Poly1305), for sending mail. */
export function encryptEmail(email: string, key: string): Promise<string> {
  return symmetricEncrypt({ key, data: normalizeEmail(email) });
}

export function decryptEmail(encrypted: string, key: string): Promise<string> {
  return symmetricDecrypt({ key, data: encrypted });
}
