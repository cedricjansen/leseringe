import { isUuid } from '../../../core/db/ids.ts';
import { CHECK_VIOLATION, isDbError, withTransaction, type Pool, type Queryable } from '../../../core/db/pool.ts';

export type Visibility = 'private' | 'public' | 'on_request';
export type JoinedVia = 'creator' | 'link' | 'direct' | 'request';
export type MembershipState = 'active' | 'requested';

export const GROUP_ADMIN = 'admin';
export const GROUP_MEMBER = 'member';

export interface Group {
  readonly id: string;
  readonly name: string;
  readonly visibility: Visibility;
  readonly createdBy: string | null;
  readonly createdAt: Date;
}

export interface Membership {
  readonly groupId: string;
  readonly userId: string;
  readonly role: string;
  readonly state: MembershipState;
  readonly joinedVia: JoinedVia;
  readonly createdAt: Date;
}

/** Refused because the group would be left without an active admin (FR-RBAC-002). */
export class LastGroupAdminError extends Error {
  override name = 'LastGroupAdminError';
  constructor() {
    super('A group needs at least one admin.');
  }
}

interface GroupRow {
  id: string;
  name: string;
  visibility: Visibility;
  created_by: string | null;
  created_at: Date;
}

interface MembershipRow {
  group_id: string;
  user_id: string;
  role: string;
  state: MembershipState;
  joined_via: JoinedVia;
  created_at: Date;
}

const GROUP_COLUMNS = 'id, name, visibility, created_by, created_at';
const MEMBERSHIP_COLUMNS = 'group_id, user_id, role, state, joined_via, created_at';

const toGroup = (r: GroupRow): Group => ({
  id: r.id,
  name: r.name,
  visibility: r.visibility,
  createdBy: r.created_by,
  createdAt: r.created_at,
});

const toMembership = (r: MembershipRow): Membership => ({
  groupId: r.group_id,
  userId: r.user_id,
  role: r.role,
  state: r.state,
  joinedVia: r.joined_via,
  createdAt: r.created_at,
});

/** Turns the database's "group needs an admin" refusal into LastGroupAdminError. */
export async function guardLastAdmin<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (isDbError(error, CHECK_VIOLATION, 'group_needs_admin')) throw new LastGroupAdminError();
    throw error;
  }
}

/** Creates a group; its creator becomes its admin (FR-RBAC-003). Visibility defaults to private (FR-GROUP-007). */
export async function createGroup(
  pool: Pool,
  input: { name: string; creatorId: string; visibility?: Visibility },
): Promise<{ group: Group; membership: Membership }> {
  return withTransaction(pool, async (tx) => {
    const groupResult = await tx.query<GroupRow>(
      `INSERT INTO groups (name, visibility, created_by) VALUES ($1, $2, $3) RETURNING ${GROUP_COLUMNS}`,
      [input.name, input.visibility ?? 'private', input.creatorId],
    );
    const group = groupResult.rows[0];
    if (!group) throw new Error('INSERT returned no row');
    const membershipResult = await tx.query<MembershipRow>(
      `INSERT INTO memberships (group_id, user_id, role, state, joined_via)
       VALUES ($1, $2, $3, 'active', 'creator') RETURNING ${MEMBERSHIP_COLUMNS}`,
      [group.id, input.creatorId, GROUP_ADMIN],
    );
    const membership = membershipResult.rows[0];
    if (!membership) throw new Error('INSERT returned no row');
    return { group: toGroup(group), membership: toMembership(membership) };
  });
}

export async function findGroup(db: Queryable, id: string): Promise<Group | undefined> {
  if (!isUuid(id)) return undefined;
  const result = await db.query<GroupRow>(`SELECT ${GROUP_COLUMNS} FROM groups WHERE id = $1`, [id]);
  return result.rows[0] ? toGroup(result.rows[0]) : undefined;
}

export async function setVisibility(db: Queryable, groupId: string, visibility: Visibility): Promise<void> {
  await db.query('UPDATE groups SET visibility = $2, updated_at = now() WHERE id = $1', [groupId, visibility]);
}

/** Adds a membership and records how it was created (FR-GROUP-008). */
export async function addMembership(
  db: Queryable,
  input: { groupId: string; userId: string; joinedVia: Exclude<JoinedVia, 'creator'>; state?: MembershipState; role?: string },
): Promise<Membership> {
  const result = await db.query<MembershipRow>(
    `INSERT INTO memberships (group_id, user_id, role, state, joined_via)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${MEMBERSHIP_COLUMNS}`,
    [input.groupId, input.userId, input.role ?? GROUP_MEMBER, input.state ?? 'active', input.joinedVia],
  );
  const row = result.rows[0];
  if (!row) throw new Error('INSERT returned no row');
  return toMembership(row);
}

export async function findMembership(db: Queryable, groupId: string, userId: string): Promise<Membership | undefined> {
  if (!isUuid(groupId) || !isUuid(userId)) return undefined;
  const result = await db.query<MembershipRow>(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships WHERE group_id = $1 AND user_id = $2`,
    [groupId, userId],
  );
  return result.rows[0] ? toMembership(result.rows[0]) : undefined;
}

export async function listMemberships(db: Queryable, groupId: string): Promise<Membership[]> {
  const result = await db.query<MembershipRow>(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships WHERE group_id = $1 ORDER BY created_at, user_id`,
    [groupId],
  );
  return result.rows.map(toMembership);
}

export async function membershipsOfUser(db: Queryable, userId: string): Promise<Membership[]> {
  const result = await db.query<MembershipRow>(
    `SELECT ${MEMBERSHIP_COLUMNS} FROM memberships WHERE user_id = $1 ORDER BY created_at, group_id`,
    [userId],
  );
  return result.rows.map(toMembership);
}

/** Changes a member's group role. Refuses to take admin rights from the last admin. */
export async function setMemberRole(db: Queryable, groupId: string, userId: string, role: string): Promise<void> {
  await guardLastAdmin(() =>
    db.query('UPDATE memberships SET role = $3, updated_at = now() WHERE group_id = $1 AND user_id = $2', [groupId, userId, role]),
  );
}

/** Ends a membership. Refuses to remove the last admin (FR-RBAC-002). */
export async function removeMembership(db: Queryable, groupId: string, userId: string): Promise<void> {
  await guardLastAdmin(() => db.query('DELETE FROM memberships WHERE group_id = $1 AND user_id = $2', [groupId, userId]));
}

/** One of the user's groups, as the group switcher lists it. */
export interface MyGroup {
  readonly id: string;
  readonly name: string;
  readonly visibility: Visibility;
  readonly role: string;
  readonly memberCount: number;
}

/** The groups a user is an active member of, by name (FR-GROUP-002, FR-GROUP-006). */
export async function myGroups(db: Queryable, userId: string): Promise<MyGroup[]> {
  const result = await db.query<{ id: string; name: string; visibility: Visibility; role: string; member_count: number }>(
    `SELECT g.id, g.name, g.visibility, m.role,
            (SELECT count(*)::int FROM memberships c WHERE c.group_id = g.id AND c.state = 'active') AS member_count
       FROM memberships m JOIN groups g ON g.id = m.group_id
      WHERE m.user_id = $1 AND m.state = 'active'
      ORDER BY lower(g.name), g.id`,
    [userId],
  );
  return result.rows.map((r) => ({ id: r.id, name: r.name, visibility: r.visibility, role: r.role, memberCount: r.member_count }));
}

/** A group's active members with their display names (FR-GROUP-003: shown to members only). */
export interface Member {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
}

export async function activeMembers(db: Queryable, groupId: string): Promise<Member[]> {
  const result = await db.query<{ id: string; display_name: string; role: string }>(
    `SELECT u.id, u.display_name, m.role
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = $1 AND m.state = 'active'
      ORDER BY m.role = 'admin' DESC, lower(u.display_name), u.id`,
    [groupId],
  );
  return result.rows.map((r) => ({ id: r.id, displayName: r.display_name, role: r.role }));
}

/** FR-GROUP-013: an admin renames the group. The name must already be cleaned. */
export async function renameGroup(db: Queryable, groupId: string, name: string): Promise<void> {
  await db.query('UPDATE groups SET name = $2, updated_at = now() WHERE id = $1', [groupId, name]);
}

/** FR-GROUP-013: an admin deletes the group and its memberships. Members' books are theirs and stay. */
export async function deleteGroup(db: Queryable, groupId: string): Promise<void> {
  await db.query('DELETE FROM groups WHERE id = $1', [groupId]);
}

/**
 * FR-GROUP-003: whether two users are active members of a common group. Only then may one see
 * the other (e.g. a profile, FR-PROF-001). A user always shares with themself.
 */
export async function sharesGroup(db: Queryable, userId: string, otherId: string): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(otherId)) return false;
  if (userId === otherId) return true;
  const result = await db.query(
    `SELECT 1 FROM memberships a JOIN memberships b ON b.group_id = a.group_id
      WHERE a.user_id = $1 AND b.user_id = $2 AND a.state = 'active' AND b.state = 'active' LIMIT 1`,
    [userId, otherId],
  );
  return result.rows.length > 0;
}

/**
 * FR-GROUP-003, FR-GROUP-004: the people a user sees: active members of one of the user's
 * groups, or of all of them (groupId null). Each person once; the user is always included.
 * A group the user is not an active member of yields only the user.
 */
export async function peopleOf(db: Queryable, userId: string, groupId: string | null): Promise<string[]> {
  if (!isUuid(userId) || (groupId !== null && !isUuid(groupId))) return [];
  const result = await db.query<{ user_id: string }>(
    `SELECT $1::uuid AS user_id
     UNION
     SELECT other.user_id
       FROM memberships mine JOIN memberships other ON other.group_id = mine.group_id
      WHERE mine.user_id = $1 AND mine.state = 'active' AND other.state = 'active'
        AND ($2::uuid IS NULL OR mine.group_id = $2::uuid)`,
    [userId, groupId],
  );
  return result.rows.map((r) => r.user_id);
}

/**
 * FR-ACC-001: groups that would be left with active members but without an admin if this user
 * went: those they are the only active admin of, with someone else active in it. By name.
 */
export async function groupsNeedingAdmin(db: Queryable, userId: string): Promise<string[]> {
  if (!isUuid(userId)) return [];
  const result = await db.query<{ name: string }>(
    `SELECT g.name FROM groups g JOIN memberships m ON m.group_id = g.id
      WHERE m.user_id = $1 AND m.state = 'active' AND m.role = 'admin'
        AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.group_id = g.id AND o.user_id <> $1 AND o.state = 'active' AND o.role = 'admin')
        AND EXISTS (SELECT 1 FROM memberships o WHERE o.group_id = g.id AND o.user_id <> $1 AND o.state = 'active')
      ORDER BY lower(g.name), g.id`,
    [userId],
  );
  return result.rows.map((r) => r.name);
}

/** FR-ACC-001: deletes the groups this user is the only active member of, with their invitations and requests. */
export async function deleteGroupsAlone(db: Queryable, userId: string): Promise<void> {
  if (!isUuid(userId)) return;
  await db.query(
    `DELETE FROM groups g USING memberships m
      WHERE m.group_id = g.id AND m.user_id = $1 AND m.state = 'active'
        AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.group_id = g.id AND o.user_id <> $1 AND o.state = 'active')`,
    [userId],
  );
}
