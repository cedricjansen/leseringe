import { createECDH } from 'node:crypto';

/** The app's key pair for sending push messages (VAPID, RFC 8292), base64url as web-push wants it. */
export interface PushKeys {
  readonly publicKey: string;
  readonly privateKey: string;
}

/** The secret's name: 32 random bytes, made on the server (npm run secrets -- generate <target> PUSH_KEY). */
export const PUSH_SECRET = 'PUSH_KEY';

/**
 * The key pair from the secret. The secret is the P-256 private key itself; the public key,
 * which browsers get, follows from it with Node's own crypto, so only one value is kept secret.
 */
export function pushKeys(secret: string): PushKeys {
  const privateKey = Buffer.from(secret.trim(), 'base64');
  if (privateKey.length !== 32) throw new Error(`${PUSH_SECRET} must be 32 bytes, base64.`);
  const ecdh = createECDH('prime256v1');
  // Refuses the rare value that is no valid key.
  ecdh.setPrivateKey(privateKey);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}
