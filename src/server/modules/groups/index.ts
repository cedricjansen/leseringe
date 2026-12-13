import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { deleteGroupsAlone, groupsNeedingAdmin } from './db/groups.ts';
import { findInvitation, redeemInvitation, type InvitationTarget } from './db/invitations.ts';
import { groupRoutes } from './routes.ts';

/** Invitation links, for the sign-up (FR-AUTH-006): no account without a valid link. */
export interface Invitations {
  /** Where a link leads, if it is valid. */
  find(token: string): Promise<InvitationTarget | undefined>;
  /** Uses the link for a new or existing user; undefined if it is not valid (any more). */
  redeem(token: string, userId: string): Promise<InvitationTarget | undefined>;
}

declare module '../../core/module.ts' {
  interface AppServices {
    invitations: Invitations;
  }
}

export { createInvitation, type InvitationTarget } from './db/invitations.ts';
export {
  addMembership,
  createGroup,
  findGroup,
  findMembership,
  GROUP_ADMIN,
  GROUP_MEMBER,
  guardLastAdmin,
  LastGroupAdminError,
  listMemberships,
  membershipsOfUser,
  peopleOf,
  removeMembership,
  setMemberRole,
  setVisibility,
  sharesGroup,
  type Group,
  type JoinedVia,
  type Membership,
  type MembershipState,
  type Visibility,
} from './db/groups.ts';

/** Core module: groups, memberships and group roles, with their routes under /api/groups. */
export const groupsModule = defineModule({
  name: 'groups',
  core: true,
  dependsOn: ['auth'],
  settings: z.strictObject({
    /** NFR-SEC-007: link lookups per address and 15 minutes. Only the browser tests raise it. */
    invitationLookups: z.number().int().min(1).max(10_000).default(30),
  }),
  services: (ctx) => {
    // FR-ACC-001: no group is left with members but without an admin; groups of one go with their member.
    ctx.services.accountDeletion?.add({
      blocker: async (db, userId) => {
        const names = await groupsNeedingAdmin(db, userId);
        return names.length > 0 ? { error: 'last_group_admin', names } : null;
      },
      before: (db, userId) => deleteGroupsAlone(db, userId),
    });
    return {
      invitations: {
        find: (token) => findInvitation(ctx.db, token),
        redeem: (token, userId) => redeemInvitation(ctx.db, token, userId),
      },
    };
  },
  routes: (scope, ctx) => groupRoutes(scope, ctx as never, { invitationLookups: ctx.settings.invitationLookups }),
});
