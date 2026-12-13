import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { api, type User } from '../../core/api.ts';

/** FR-AUTH-008: whether this browser can use passkeys at all. */
export function passkeysSupported(): boolean {
  return browserSupportsWebAuthn();
}

/** How a passkey attempt ended: the user, cancelled by the person, or failed. */
export type PasskeyResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly cancelled: boolean };

function failed(error: unknown): { ok: false; cancelled: boolean } {
  // The person closed the Face ID prompt, or the device has no passkey for this app.
  const cancelled = error instanceof WebAuthnError ? error.code === 'ERROR_CEREMONY_ABORTED' || error.name === 'NotAllowedError' : error instanceof Error && error.name === 'NotAllowedError';
  return { ok: false, cancelled };
}

/** Signs in with a passkey of this device; no address is needed (FR-AUTH-008). */
export async function signInWithPasskey(): Promise<PasskeyResult<User>> {
  const options = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>('POST', 'auth/passkey/sign-in/options', {});
  if (!options.ok) return { ok: false, cancelled: false };
  let response;
  try {
    response = await startAuthentication({ optionsJSON: options.data });
  } catch (error) {
    return failed(error);
  }
  const result = await api<{ user: User }>('POST', 'auth/passkey/sign-in', { response });
  return result.ok ? { ok: true, value: result.data.user } : { ok: false, cancelled: false };
}

/** Makes a passkey for the signed-in user on this device. */
export async function addPasskey(): Promise<PasskeyResult<true>> {
  const options = await api<Parameters<typeof startRegistration>[0]['optionsJSON']>('POST', 'auth/passkey/register/options', {});
  if (!options.ok) return { ok: false, cancelled: false };
  let response;
  try {
    response = await startRegistration({ optionsJSON: options.data });
  } catch (error) {
    return failed(error);
  }
  const result = await api('POST', 'auth/passkey/register', { response });
  return result.ok ? { ok: true, value: true } : { ok: false, cancelled: false };
}
