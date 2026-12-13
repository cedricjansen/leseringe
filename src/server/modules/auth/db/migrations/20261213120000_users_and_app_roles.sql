-- Up Migration

-- Sign-in data (email, password hash, sessions) is added by T06 in its own migrations.
CREATE TABLE users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40 AND display_name = btrim(display_name)),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Roles are data (FR-RBAC-004): a new role is a row, and granting one is a row.
CREATE TABLE app_roles (
  name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z_]{1,30}$')
);
INSERT INTO app_roles (name) VALUES ('app_admin');

CREATE TABLE user_app_roles (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text NOT NULL REFERENCES app_roles (name),
  granted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

-- Down Migration

DROP TABLE user_app_roles;
DROP TABLE app_roles;
DROP TABLE users;
