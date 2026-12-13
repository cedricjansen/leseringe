const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const DEFAULT_PORT: Record<string, string> = { 'http:': '80', 'https:': '443' };

/**
 * NFR-SEC-008: protection against cross-site request forgery. A request that changes something
 * must come from a page of this site: browsers always send Origin with such requests, and another
 * site cannot set it. Together with SameSite cookies (T06) this follows the OWASP recommendation.
 */
export function isSameOrigin(method: string, origin: string | undefined, host: string | undefined): boolean {
  if (SAFE_METHODS.has(method)) return true;
  if (!origin || !host) return false;
  try {
    const from = new URL(origin);
    const defaultPort = DEFAULT_PORT[from.protocol];
    if (!defaultPort) return false;
    const target = new URL(`${from.protocol}//${host}`);
    return from.hostname === target.hostname && (from.port || defaultPort) === (target.port || defaultPort);
  } catch {
    return false;
  }
}
