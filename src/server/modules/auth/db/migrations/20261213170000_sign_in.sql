-- Up Migration

-- T06: sign-in with email and password, managed by Better Auth (NFR-SEC-001).
-- NFR-SEC-017: the email address is stored encrypted, and found by a keyed hash. The column Better
-- Auth looks users up by holds only that hash, as "<hash>@hash.invalid", never the address.
ALTER TABLE users
  ADD COLUMN email_lookup    text UNIQUE CHECK (email_lookup ~ '^[0-9a-f]{64}@hash\.invalid$'),
  ADD COLUMN email_encrypted text CHECK (char_length(email_encrypted) <= 2000),
  ADD COLUMN email_verified  boolean NOT NULL DEFAULT false,
  ADD COLUMN image           text CHECK (image IS NULL),
  ADD COLUMN language        text CHECK (language ~ '^[a-z]{2,3}$'),
  ADD CONSTRAINT email_lookup_and_encrypted CHECK ((email_lookup IS NULL) = (email_encrypted IS NULL));

-- NFR-SEC-016: only a hash of each session token is stored (64 hex characters; a raw token cannot
-- match). No address or browser is stored with a session.
CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz NOT NULL,
  ip_address  text CHECK (ip_address IS NULL OR ip_address = ''),
  user_agent  text CHECK (user_agent IS NULL OR user_agent = ''),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id ON sessions (user_id);

-- Sign-in methods of a user. FR-AUTH-003: passwords only as Argon2id hashes.
CREATE TABLE auth_accounts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id                text NOT NULL,
  provider_id               text NOT NULL,
  access_token              text,
  refresh_token             text,
  id_token                  text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  password_hash             text CHECK (password_hash IS NULL OR password_hash LIKE '$argon2id$%'),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX auth_accounts_user_id ON auth_accounts (user_id);

-- One-time codes, stored hashed (NFR-SEC-016), each expiring.
CREATE TABLE auth_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_verifications_identifier ON auth_verifications (identifier);

-- Down Migration

DROP TABLE auth_verifications;
DROP TABLE auth_accounts;
DROP TABLE sessions;
ALTER TABLE users
  DROP CONSTRAINT email_lookup_and_encrypted,
  DROP COLUMN language,
  DROP COLUMN image,
  DROP COLUMN email_verified,
  DROP COLUMN email_encrypted,
  DROP COLUMN email_lookup;
