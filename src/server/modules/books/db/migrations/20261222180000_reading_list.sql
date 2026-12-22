-- Up Migration

-- T61, FR-LIST-001 to FR-LIST-008: books a user wants to read. Only a title is needed; ring,
-- country and pages are kept when known, for starting the book. Not part of rings, seasons or Activity.
CREATE TABLE reading_list (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  author     text CHECK (char_length(author) BETWEEN 1 AND 100),
  -- NFR-SEC-011: checked by the route as a book's cover is.
  cover_url  text CHECK (char_length(cover_url) <= 300),
  isbn       text CHECK (char_length(isbn) BETWEEN 10 AND 13),
  ring       text CHECK (ring IN ('europe', 'asia', 'africa', 'oceania', 'americas')),
  country    text CHECK (country ~ '^[A-Z]{2}$'),
  pages      integer CHECK (pages BETWEEN 1 AND 20000),
  -- FR-LIST-003: never shown to anyone else.
  note       text CHECK (char_length(note) BETWEEN 1 AND 500),
  -- FR-LIST-002: whose book it was.
  from_user  uuid REFERENCES users (id) ON DELETE SET NULL,
  -- FR-LIST-005: ticked off without counting for a ring.
  read_at    timestamptz,
  added_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT country_has_ring CHECK (country IS NULL OR ring IS NOT NULL)
);
CREATE INDEX reading_list_user_id ON reading_list (user_id, added_at DESC);
CREATE INDEX reading_list_from_user ON reading_list (from_user);

-- Down Migration

DROP TABLE reading_list;
