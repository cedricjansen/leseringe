-- Up Migration

-- FR-LIST-001: newest first by the order of adding, not by the clock, which may be set back.
ALTER TABLE reading_list ADD COLUMN position bigint GENERATED ALWAYS AS IDENTITY;
DROP INDEX reading_list_user_id;
CREATE INDEX reading_list_user_id ON reading_list (user_id, position DESC);

-- Down Migration

DROP INDEX reading_list_user_id;
ALTER TABLE reading_list DROP COLUMN position;
CREATE INDEX reading_list_user_id ON reading_list (user_id, added_at DESC);
