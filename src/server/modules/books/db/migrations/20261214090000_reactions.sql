-- Up Migration

-- T13: reactions to board entries (FR-BOARD-002, FR-BOARD-005). An entry is a book's start or
-- finish; each person reacts with any number of different single emojis (up to a limit).
CREATE TABLE reactions (
  book_id    uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('started', 'finished')),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- One emoji; checked by the app, bounded here (NFR-SEC-004).
  emoji      text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, kind, user_id, emoji)
);

-- FR-ACC-001: a person's reactions are found (and removed) with them.
CREATE INDEX reactions_user ON reactions (user_id);

-- Down Migration

DROP TABLE reactions;
