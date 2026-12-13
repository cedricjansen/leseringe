/**
 * Route permissions (NFR-CORE-SEC, FR-RBAC-001, NFR-SEC-006). Every API route declares one; there is
 * no default, and nothing is allowed unless a role grants it.
 */
export type Permission =
  | 'public'
  | 'signedIn'
  | 'appAdmin'
  /** A role in the group whose ID is in the route parameter `param`. */
  | { readonly group: 'member' | 'admin'; readonly param: string };

/** Looks up roles. Implemented by the auth and groups modules, injected at start. */
export interface AccessResolver {
  appRoles(userId: string): Promise<readonly string[]>;
  /** The user's role in an active membership of the group, or null if not a member. */
  groupRole(userId: string, groupId: string): Promise<string | null>;
}

export type Decision = { readonly allowed: true } | { readonly allowed: false; readonly status: 401 | 403 | 404 };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPermission(value: unknown): value is Permission {
  if (value === 'public' || value === 'signedIn' || value === 'appAdmin') return true;
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { group?: unknown; param?: unknown };
  return (v.group === 'member' || v.group === 'admin') && typeof v.param === 'string' && v.param.length > 0;
}

/**
 * 401 when not signed in. For group routes, non-members get 404, exactly as for a group that does
 * not exist, so guessing an ID reveals nothing; members without the needed role get 403.
 */
export async function decide(
  permission: Permission,
  actorId: string | null,
  params: Readonly<Record<string, unknown>>,
  resolver: AccessResolver,
): Promise<Decision> {
  if (permission === 'public') return { allowed: true };
  if (actorId === null) return { allowed: false, status: 401 };
  if (permission === 'signedIn') return { allowed: true };
  if (permission === 'appAdmin') {
    return (await resolver.appRoles(actorId)).includes('app_admin') ? { allowed: true } : { allowed: false, status: 403 };
  }
  const groupId = params[permission.param];
  if (typeof groupId !== 'string' || !UUID.test(groupId)) return { allowed: false, status: 404 };
  const role = await resolver.groupRole(actorId, groupId.toLowerCase());
  if (role === null) return { allowed: false, status: 404 };
  if (permission.group === 'admin' && role !== 'admin') return { allowed: false, status: 403 };
  return { allowed: true };
}
