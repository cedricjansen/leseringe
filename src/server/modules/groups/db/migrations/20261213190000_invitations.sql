-- Up Migration

-- FR-RBAC-005, FR-AUTH-006, NFR-SEC-007, NFR-SEC-016: invitation links. Only a hash of the token
-- is stored. A group link works for several people for 7 days; the first admin's link (no group)
-- works once and makes its user app admin (FR-RBAC-003).
CREATE TABLE invitations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash       text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  group_id         uuid REFERENCES groups (id) ON DELETE CASCADE,
  grants_app_admin boolean NOT NULL DEFAULT false,
  max_uses         integer CHECK (max_uses IS NULL OR max_uses > 0),
  uses             integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  created_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  revoked_at       timestamptz,
  CONSTRAINT invitation_has_purpose CHECK (group_id IS NOT NULL OR grants_app_admin),
  CONSTRAINT uses_within_limit CHECK (max_uses IS NULL OR uses <= max_uses)
);
CREATE INDEX invitations_group_id ON invitations (group_id);

-- Down Migration

DROP TABLE invitations;
