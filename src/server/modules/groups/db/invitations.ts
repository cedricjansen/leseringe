import { createHash, randomBytes } from 'node:crypto';
import { isUuid } from '../../../core/db/ids.ts';
import { withTransaction, type Pool, type Queryable } from '../../../core/db/pool.ts';
import { grantAppRole } from '../../auth/index.ts';

/** FR-RBAC-005: a link works for 7 days. */
export const INVITATION_DAYS = 7;

/** 256 random bits, URL-safe: unguessable (NFR-SEC-007). */
export const newToken = (): string => randomBytes(32).toString('base64url');
/** NFR-SEC-016: only this is stored. */
export const hashInvitationToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');
/** The shape of a token, checked before any lookup. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** What a valid link leads to. */
export interface InvitationTarget {
  readonly groupId: string | null;
  readonly groupName: string | null;
  readonly grantsAppAdmin: boolean;
}

export interface ActiveInvitation {
  readonly id: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly uses: number;
}

const VALID = `revoked_at IS NULL AND expires_at > now() AND (max_uses IS NULL OR uses < max_uses)`;

/** Creates a link for a group (FR-RBAC-005) or the first admin's one-use link (FR-RBAC-003); returns its token once. */
export async function createInvitation(
  db: Queryable,
  input: { groupId?: string; grantsAppAdmin?: boolean; maxUses?: number; createdBy?: string; days?: number },
): Promise<{ token: string; id: string; expiresAt: Date }> {
  const token = newToken();
  const result = await db.query<{ id: string; expires_at: Date }>(
    `INSERT INTO invitations (token_hash, group_id, grants_app_admin, max_uses, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING id, expires_at`,
    [hashInvitationToken(token), input.groupId ?? null, input.grantsAppAdmin ?? false, input.maxUses ?? null, input.createdBy ?? null, input.days ?? INVITATION_DAYS],
  );
  const row = result.rows[0];
  if (!row) throw new Error('INSERT returned no row');
  return { token, id: row.id, expiresAt: row.expires_at };
}

/** Where a link leads, if it is valid: not expired, not revoked, not used up. */
export async function findInvitation(db: Queryable, token: string): Promise<InvitationTarget | undefined> {
  if (!TOKEN_PATTERN.test(token)) return undefined;
  const result = await db.query<{ group_id: string | null; name: string | null; grants_app_admin: boolean }>(
    `SELECT i.group_id, g.name, i.grants_app_admin
       FROM invitations i LEFT JOIN groups g ON g.id = i.group_id
      WHERE i.token_hash = $1 AND ${VALID}`,
    [hashInvitationToken(token)],
  );
  const row = result.rows[0];
  return row ? { groupId: row.group_id, groupName: row.name, grantsAppAdmin: row.grants_app_admin } : undefined;
}

/**
 * Uses a link for a user (FR-AUTH-002, FR-AUTH-011): joins its group and grants app admin if it
 * says so, all at once. False if the link is not valid (any more). Joining a group one is already
 * in changes nothing.
 */
export async function redeemInvitation(pool: Pool, token: string, userId: string): Promise<InvitationTarget | undefined> {
  if (!TOKEN_PATTERN.test(token) || !isUuid(userId)) return undefined;
  return withTransaction(pool, async (tx) => {
    const used = await tx.query<{ group_id: string | null; grants_app_admin: boolean }>(
      `UPDATE invitations SET uses = uses + 1 WHERE token_hash = $1 AND ${VALID} RETURNING group_id, grants_app_admin`,
      [hashInvitationToken(token)],
    );
    const row = used.rows[0];
    if (!row) return undefined;
    let groupName: string | null = null;
    if (row.group_id) {
      await tx.query(
        `INSERT INTO memberships (group_id, user_id, role, state, joined_via) VALUES ($1, $2, 'member', 'active', 'link')
         ON CONFLICT (group_id, user_id) DO UPDATE SET state = 'active', updated_at = now()`,
        [row.group_id, userId],
      );
      const group = await tx.query<{ name: string }>('SELECT name FROM groups WHERE id = $1', [row.group_id]);
      groupName = group.rows[0]?.name ?? null;
    }
    if (row.grants_app_admin) await grantAppRole(tx, userId, 'app_admin');
    return { groupId: row.group_id, groupName, grantsAppAdmin: row.grants_app_admin };
  });
}

/** The group's links that still work, newest first, for its admin (FR-RBAC-005). */
export async function activeInvitations(db: Queryable, groupId: string): Promise<ActiveInvitation[]> {
  const result = await db.query<{ id: string; created_at: Date; expires_at: Date; uses: number }>(
    `SELECT id, created_at, expires_at, uses FROM invitations WHERE group_id = $1 AND ${VALID} ORDER BY created_at DESC, id`,
    [groupId],
  );
  return result.rows.map((r) => ({ id: r.id, createdAt: r.created_at, expiresAt: r.expires_at, uses: r.uses }));
}

/** FR-RBAC-005: a revoked link stops working at once. False if the group has no such link. */
export async function revokeInvitation(db: Queryable, groupId: string, invitationId: string): Promise<boolean> {
  if (!isUuid(invitationId)) return false;
  const result = await db.query('UPDATE invitations SET revoked_at = now() WHERE id = $1 AND group_id = $2 AND revoked_at IS NULL', [invitationId, groupId]);
  return (result.rowCount ?? 0) > 0;
}

/** Revokes all of a group's links, before a new one replaces them. */
export async function revokeGroupInvitations(db: Queryable, groupId: string): Promise<void> {
  await db.query('UPDATE invitations SET revoked_at = now() WHERE group_id = $1 AND revoked_at IS NULL', [groupId]);
}
