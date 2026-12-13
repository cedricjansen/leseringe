-- Up Migration

CREATE TABLE groups (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40 AND name = btrim(name)),
  -- FR-GROUP-007: private (default), public, or public on request.
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public', 'on_request')),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Roles are data (FR-RBAC-004).
CREATE TABLE group_roles (
  name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z_]{1,30}$')
);
INSERT INTO group_roles (name) VALUES ('admin'), ('member');

-- FR-GROUP-008: how a membership was created and its state.
CREATE TABLE memberships (
  group_id   uuid NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'member' REFERENCES group_roles (name),
  state      text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'requested')),
  joined_via text NOT NULL CHECK (joined_via IN ('creator', 'link', 'direct', 'request')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id),
  CONSTRAINT admin_is_active CHECK (role <> 'admin' OR state = 'active')
);
CREATE INDEX memberships_user_id ON memberships (user_id);

-- FR-RBAC-002: a group always has at least one active admin. Checked at commit, so a
-- transaction may hand over admin rights in several steps.
CREATE FUNCTION assert_group_has_admin(target uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM groups WHERE id = target)
     AND NOT EXISTS (SELECT 1 FROM memberships WHERE group_id = target AND role = 'admin' AND state = 'active') THEN
    RAISE EXCEPTION 'A group needs at least one admin.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'group_needs_admin';
  END IF;
END;
$$;

CREATE FUNCTION memberships_check_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_group_has_admin(OLD.group_id);
  IF TG_OP = 'UPDATE' AND NEW.group_id <> OLD.group_id THEN
    PERFORM assert_group_has_admin(NEW.group_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION groups_check_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_group_has_admin(NEW.id);
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER memberships_keep_admin
  AFTER UPDATE OR DELETE ON memberships
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION memberships_check_admin();

CREATE CONSTRAINT TRIGGER groups_need_admin
  AFTER INSERT ON groups
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION groups_check_admin();

-- Down Migration

DROP TRIGGER groups_need_admin ON groups;
DROP TRIGGER memberships_keep_admin ON memberships;
DROP FUNCTION groups_check_admin();
DROP FUNCTION memberships_check_admin();
DROP FUNCTION assert_group_has_admin(uuid);
DROP TABLE memberships;
DROP TABLE group_roles;
DROP TABLE groups;
