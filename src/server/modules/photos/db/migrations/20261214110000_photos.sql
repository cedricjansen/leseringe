-- Up Migration

-- T17: profile photos (FR-PROF-002), one per person, re-encoded and stripped (NFR-SEC-010).
CREATE TABLE photos (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  -- A small square JPEG made by the server; never the uploaded file itself.
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 200000),
  -- Changes with each new photo, so browsers may keep a photo as long as they like.
  version text NOT NULL CHECK (version ~ '^[a-z0-9]{1,20}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE photos;
