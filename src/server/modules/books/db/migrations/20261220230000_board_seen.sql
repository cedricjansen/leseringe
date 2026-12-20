-- Up Migration

-- T43, FR-BOARD-007: when each person last opened Activity, so what is new since then shows
-- on every device. Without a row, the person has never opened it.
CREATE TABLE board_seen (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL
);

-- Down Migration

DROP TABLE board_seen;
