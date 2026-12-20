-- Up Migration

-- T36: comments on one's entries and replies to one's comments (FR-COMMENT-005), and mentions
-- (FR-COMMENT-008), each switchable like the other kinds; on until switched off.
ALTER TABLE notification_settings
  ADD COLUMN comments boolean NOT NULL DEFAULT true,
  ADD COLUMN mentions boolean NOT NULL DEFAULT true;

-- Down Migration

ALTER TABLE notification_settings DROP COLUMN mentions, DROP COLUMN comments;
