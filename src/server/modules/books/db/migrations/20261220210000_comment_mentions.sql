-- Up Migration

-- T42, FR-COMMENT-008: the people a comment mentions, by user ID. The text holds "<@id>" where
-- the mention stands; only the IDs listed here are mentions, so text that merely looks like one
-- is not. A mention goes with the comment and with the mentioned person's account.
CREATE TABLE comment_mentions (
  comment_id uuid NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX comment_mentions_user ON comment_mentions (user_id);

-- Down Migration

DROP TABLE comment_mentions;
