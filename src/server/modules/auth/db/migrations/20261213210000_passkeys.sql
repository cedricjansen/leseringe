-- Up Migration

-- FR-AUTH-008: passkeys, managed by Better Auth's passkey plugin. Only public keys are stored; the
-- private key never leaves the person's device.
CREATE TABLE passkeys (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name           text CHECK (char_length(name) <= 100),
  public_key     text NOT NULL CHECK (char_length(public_key) <= 4000),
  credential_id  text NOT NULL UNIQUE CHECK (char_length(credential_id) <= 2000),
  counter        bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  device_type    text NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up      boolean NOT NULL,
  transports     text CHECK (char_length(transports) <= 200),
  aaguid         text CHECK (char_length(aaguid) <= 64),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX passkeys_user_id ON passkeys (user_id);

-- FR-AUTH-004: Google's sign-in tokens are never kept (the app does not call Google afterwards).
ALTER TABLE auth_accounts ADD CONSTRAINT auth_accounts_no_tokens
  CHECK (access_token IS NULL AND refresh_token IS NULL AND id_token IS NULL);

-- Down Migration

ALTER TABLE auth_accounts DROP CONSTRAINT auth_accounts_no_tokens;
DROP TABLE passkeys;
