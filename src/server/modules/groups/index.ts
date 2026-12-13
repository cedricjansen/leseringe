import { defineModule } from '../../core/module.ts';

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
  removeMembership,
  setMemberRole,
  setVisibility,
  type Group,
  type JoinedVia,
  type Membership,
  type MembershipState,
  type Visibility,
} from './db/groups.ts';

/** Core module: groups, memberships and group roles. Screens and routes follow in T07. */
export const groupsModule = defineModule({
  name: 'groups',
  core: true,
  dependsOn: ['auth'],
});
