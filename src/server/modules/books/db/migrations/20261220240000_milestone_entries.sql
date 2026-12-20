-- Up Migration

-- T44, FR-BOARD-008: milestones are entries too, with reactions and comments: "ring" (the first
-- book of a ring in a season) and "rings" (the book that filled all five).
ALTER TABLE reactions DROP CONSTRAINT reactions_kind_check;
ALTER TABLE reactions ADD CONSTRAINT reactions_kind_check CHECK (kind IN ('started', 'finished', 'ring', 'rings'));
ALTER TABLE comments DROP CONSTRAINT comments_kind_check;
ALTER TABLE comments ADD CONSTRAINT comments_kind_check CHECK (kind IN ('started', 'finished', 'ring', 'rings'));

-- Down Migration

DELETE FROM comments WHERE kind IN ('ring', 'rings');
DELETE FROM reactions WHERE kind IN ('ring', 'rings');
ALTER TABLE comments DROP CONSTRAINT comments_kind_check;
ALTER TABLE comments ADD CONSTRAINT comments_kind_check CHECK (kind IN ('started', 'finished'));
ALTER TABLE reactions DROP CONSTRAINT reactions_kind_check;
ALTER TABLE reactions ADD CONSTRAINT reactions_kind_check CHECK (kind IN ('started', 'finished'));
