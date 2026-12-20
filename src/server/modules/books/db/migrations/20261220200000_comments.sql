-- Up Migration

-- T35: comments on Activity entries (FR-COMMENT-001 to FR-COMMENT-004). An entry is a book's
-- start or finish, as for reactions. A reply names the comment it answers (one level, as in
-- messengers); if that one goes with its author's account, the reply stays without it.
CREATE TABLE comments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('started', 'finished')),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  parent_id  uuid REFERENCES comments (id) ON DELETE SET NULL,
  -- NFR-SEC-004: at most 1000 characters, checked and cleaned by the app; bounded here.
  body       text NOT NULL CHECK (char_length(body) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at  timestamptz,
  -- FR-COMMENT-004: a deleted comment with replies stays as "Comment deleted", without its text.
  deleted_at timestamptz,
  CONSTRAINT deleted_has_no_text CHECK (deleted_at IS NULL OR body = '')
);

CREATE INDEX comments_entry ON comments (book_id, kind, created_at);
CREATE INDEX comments_user ON comments (user_id);
CREATE INDEX comments_parent ON comments (parent_id);

-- FR-COMMENT-006: reactions on comments, with the rules of entry reactions.
CREATE TABLE comment_reactions (
  comment_id uuid NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  emoji      text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id, emoji)
);

CREATE INDEX comment_reactions_user ON comment_reactions (user_id);

-- Down Migration

DROP TABLE comment_reactions;
DROP TABLE comments;
