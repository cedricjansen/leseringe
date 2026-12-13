import type { Pool } from './core/db/pool.ts';
import type { AccessResolver } from './core/security/permissions.ts';
import { appRolesOf } from './modules/auth/index.ts';
import { findMembership } from './modules/groups/index.ts';

/** Roles come from the auth module (app roles) and the groups module (active memberships). */
export function accessResolver(db: Pool): AccessResolver {
  return {
    appRoles: (userId) => appRolesOf(db, userId),
    groupRole: async (userId, groupId) => {
      const membership = await findMembership(db, groupId, userId);
      return membership?.state === 'active' ? membership.role : null;
    },
  };
}
