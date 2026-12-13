import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { id, LIMITS, text } from '../../core/security/text.ts';
import { withTransaction } from '../../core/db/pool.ts';
import { activeInvitations, createInvitation, findInvitation, redeemInvitation, revokeGroupInvitations, revokeInvitation, TOKEN_PATTERN } from './db/invitations.ts';
import {
  activeMembers,
  createGroup,
  deleteGroup,
  findGroup,
  findMembership,
  GROUP_ADMIN,
  GROUP_MEMBER,
  LastGroupAdminError,
  myGroups,
  removeMembership,
  renameGroup,
  setMemberRole,
  setVisibility,
} from './db/groups.ts';

const visibility = z.enum(['private', 'public', 'on_request']);
const groupParams = z.strictObject({ groupId: id });
const lastAdmin = { error: 'last_admin' };
const token = z.string().regex(TOKEN_PATTERN);
const invalidInvitation = { error: 'invitation_invalid' };

export interface GroupRouteOptions {
  /** NFR-SEC-007: looking up invitation links, per address and 15 minutes. */
  readonly invitationLookups: number;
}

/**
 * Groups (FR-GROUP-001 to -013, FR-RBAC-002, FR-RBAC-003). Group routes check membership first:
 * a non-member gets 404, the same as for a group that does not exist (FR-GROUP-012).
 */
export function groupRoutes(scope: FastifyInstance, ctx: ModuleContext, options: GroupRouteOptions): void {
  const LOOKUPS = { max: options.invitationLookups, timeWindow: 15 * 60_000 };
  const actor = (request: { actorId: string | null }): string => {
    if (!request.actorId) throw new Error('Route without a signed-in actor');
    return request.actorId;
  };

  scope.get('/', { config: { permission: 'signedIn', audit: false } }, async (request) => ({
    groups: await myGroups(ctx.db, actor(request)),
  }));

  // FR-RBAC-003, FR-GROUP-005: anyone can create a group, names it, and becomes its admin.
  scope.post(
    '/',
    {
      config: { permission: 'signedIn', audit: { action: 'groups.create' } },
      schema: { body: z.strictObject({ name: text(LIMITS.groupName), visibility: visibility.default('private') }) },
    },
    async (request, reply) => {
      const body = request.body as { name: string; visibility: z.infer<typeof visibility> };
      const { group } = await createGroup(ctx.db, { name: body.name, visibility: body.visibility, creatorId: actor(request) });
      return reply.code(201).send({ group: { id: group.id, name: group.name, visibility: group.visibility, role: GROUP_ADMIN, memberCount: 1 } });
    },
  );

  scope.get(
    '/:groupId',
    { config: { permission: { group: 'member', param: 'groupId' }, audit: false }, schema: { params: groupParams } },
    async (request, reply) => {
      const { groupId } = request.params as { groupId: string };
      const [group, members, mine] = await Promise.all([
        findGroup(ctx.db, groupId),
        activeMembers(ctx.db, groupId),
        findMembership(ctx.db, groupId, actor(request)),
      ]);
      if (!group || !mine) return reply.code(404).send({ error: 'not_found' });
      const me = actor(request);
      return {
        group: { id: group.id, name: group.name, visibility: group.visibility, role: mine.role, members: members.map((m) => ({ ...m, you: m.id === me })) },
      };
    },
  );

  // FR-GROUP-013, FR-GROUP-007: the admin renames the group or changes its visibility.
  scope.patch(
    '/:groupId',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.update', target: 'groupId' } },
      schema: {
        params: groupParams,
        body: z
          .strictObject({ name: text(LIMITS.groupName).optional(), visibility: visibility.optional() })
          .refine((b) => b.name !== undefined || b.visibility !== undefined, { message: 'Nothing to change.' }),
      },
    },
    async (request, reply) => {
      const { groupId } = request.params as { groupId: string };
      const body = request.body as { name?: string; visibility?: z.infer<typeof visibility> };
      await withTransaction(ctx.db, async (tx) => {
        if (body.name !== undefined) await renameGroup(tx, groupId, body.name);
        if (body.visibility !== undefined) await setVisibility(tx, groupId, body.visibility);
      });
      return reply.code(204).send();
    },
  );

  scope.delete(
    '/:groupId',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.delete', target: 'groupId' } },
      schema: { params: groupParams },
    },
    async (request, reply) => {
      await deleteGroup(ctx.db, (request.params as { groupId: string }).groupId);
      return reply.code(204).send();
    },
  );

  // FR-GROUP-013: the last admin must hand over or delete the group first.
  scope.post(
    '/:groupId/leave',
    {
      config: { permission: { group: 'member', param: 'groupId' }, audit: { action: 'groups.leave', target: 'groupId' } },
      schema: { params: groupParams, body: z.strictObject({}) },
    },
    async (request, reply) => {
      try {
        await removeMembership(ctx.db, (request.params as { groupId: string }).groupId, actor(request));
      } catch (error) {
        if (error instanceof LastGroupAdminError) return reply.code(409).send(lastAdmin);
        throw error;
      }
      return reply.code(204).send();
    },
  );

  // FR-RBAC-002: the admin makes a member admin, or takes the role back; never from the last admin.
  scope.put(
    '/:groupId/members/:userId/role',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.member_role', target: 'groupId' } },
      schema: {
        params: z.strictObject({ groupId: id, userId: id }),
        body: z.strictObject({ role: z.enum([GROUP_ADMIN, GROUP_MEMBER]) }),
      },
    },
    async (request, reply) => {
      const { groupId, userId } = request.params as { groupId: string; userId: string };
      const membership = await findMembership(ctx.db, groupId, userId);
      if (membership?.state !== 'active') return reply.code(404).send({ error: 'not_found' });
      try {
        await setMemberRole(ctx.db, groupId, userId, (request.body as { role: string }).role);
      } catch (error) {
        if (error instanceof LastGroupAdminError) return reply.code(409).send(lastAdmin);
        throw error;
      }
      return reply.code(204).send();
    },
  );

  // FR-AUTH-006, FR-AUTH-011: what a link leads to, shown before signing up or joining. The
  // token travels in the body, never in an address, so it stays out of logs (NFR-SEC-022).
  scope.post(
    '/invitations/preview',
    {
      config: { permission: 'public', audit: false, rateLimit: LOOKUPS },
      schema: { body: z.strictObject({ token }) },
    },
    async (request, reply) => {
      const target = await findInvitation(ctx.db, (request.body as { token: string }).token);
      if (!target) return reply.code(404).send(invalidInvitation);
      return { invitation: { groupName: target.groupName, admin: target.grantsAppAdmin } };
    },
  );

  // FR-AUTH-011: an existing user joins the group with the account they have.
  scope.post(
    '/invitations/accept',
    {
      config: { permission: 'signedIn', audit: { action: 'groups.invitation_accept' }, rateLimit: LOOKUPS },
      schema: { body: z.strictObject({ token }) },
    },
    async (request, reply) => {
      const target = await redeemInvitation(ctx.db, (request.body as { token: string }).token, actor(request));
      if (!target) return reply.code(404).send(invalidInvitation);
      return { joined: { groupId: target.groupId, groupName: target.groupName, admin: target.grantsAppAdmin } };
    },
  );

  // FR-RBAC-005: the admin creates the group's link; the token is shown once and stored only as a
  // hash. A group has one link at a time: a new one replaces the old, which stops working.
  scope.post(
    '/:groupId/invitations',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.invitation_create', target: 'groupId' } },
      schema: { params: groupParams, body: z.strictObject({}) },
    },
    async (request, reply) => {
      const { groupId } = request.params as { groupId: string };
      const created = await withTransaction(ctx.db, async (tx) => {
        await revokeGroupInvitations(tx, groupId);
        return createInvitation(tx, { groupId, createdBy: actor(request) });
      });
      return reply.code(201).send({ invitation: { id: created.id, token: created.token, expiresAt: created.expiresAt } });
    },
  );

  scope.get(
    '/:groupId/invitations',
    { config: { permission: { group: 'admin', param: 'groupId' }, audit: false }, schema: { params: groupParams } },
    async (request) => ({ invitations: await activeInvitations(ctx.db, (request.params as { groupId: string }).groupId) }),
  );

  // FR-RBAC-005: a revoked link stops working at once.
  scope.delete(
    '/:groupId/invitations/:invitationId',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.invitation_revoke', target: 'groupId' } },
      schema: { params: z.strictObject({ groupId: id, invitationId: id }) },
    },
    async (request, reply) => {
      const { groupId, invitationId } = request.params as { groupId: string; invitationId: string };
      if (!(await revokeInvitation(ctx.db, groupId, invitationId))) return reply.code(404).send({ error: 'not_found' });
      return reply.code(204).send();
    },
  );

  // FR-RBAC-005: the admin removes a member. Leaving oneself goes through /leave.
  scope.delete(
    '/:groupId/members/:userId',
    {
      config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'groups.member_remove', target: 'groupId' } },
      schema: { params: z.strictObject({ groupId: id, userId: id }) },
    },
    async (request, reply) => {
      const { groupId, userId } = request.params as { groupId: string; userId: string };
      if (userId === actor(request)) return reply.code(400).send({ error: 'use_leave' });
      const membership = await findMembership(ctx.db, groupId, userId);
      if (!membership) return reply.code(404).send({ error: 'not_found' });
      try {
        await removeMembership(ctx.db, groupId, userId);
      } catch (error) {
        if (error instanceof LastGroupAdminError) return reply.code(409).send(lastAdmin);
        throw error;
      }
      return reply.code(204).send();
    },
  );
}
