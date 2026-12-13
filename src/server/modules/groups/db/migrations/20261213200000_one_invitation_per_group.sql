-- Up Migration

-- FR-RBAC-005: a group has one invitation link at a time. Links made before that rule: only the
-- newest of each group keeps working.
UPDATE invitations i SET revoked_at = now()
 WHERE i.group_id IS NOT NULL
   AND i.revoked_at IS NULL
   AND EXISTS (
     SELECT 1 FROM invitations newer
      WHERE newer.group_id = i.group_id AND newer.revoked_at IS NULL
        AND (newer.created_at, newer.id) > (i.created_at, i.id)
   );

-- Down Migration

-- Revoked links stay revoked.
SELECT 1;
