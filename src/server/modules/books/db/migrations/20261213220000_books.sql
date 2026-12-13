-- Up Migration

-- T10: books belong to the reader, not to a group (FR-BOOK-007), so they show in all of the
-- reader's groups and stay when a group is left. Removed with the account.
CREATE TABLE books (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- NFR-SEC-004: title 200, author 100 characters.
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  author       text CHECK (char_length(author) BETWEEN 1 AND 100),
  -- NFR-SEC-011: covers only from the allowed book services, in their fixed form.
  cover_url    text CHECK (
    cover_url ~ '^https://covers\.openlibrary\.org/b/id/[1-9][0-9]{0,11}-M\.jpg$'
    OR cover_url ~ '^https://books\.google\.com/books/content\?id=[A-Za-z0-9_-]{6,20}&printsec=frontcover&img=1&zoom=1&source=gbs_api$'
  ),
  -- FR-RING-001: any book under any ring.
  ring         text NOT NULL CHECK (ring IN ('europe', 'asia', 'africa', 'oceania', 'americas')),
  -- FR-MAP-005: optional; without it the pin sits at the continent's centre.
  country      text CHECK (country ~ '^[A-Z]{2}$'),
  -- FR-BOOK-004: started, later finished (T11).
  status       text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'finished')),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finished_has_time CHECK ((status = 'finished') = (finished_at IS NOT NULL))
);
CREATE INDEX books_user_id ON books (user_id, started_at DESC);

-- Down Migration

DROP TABLE books;
