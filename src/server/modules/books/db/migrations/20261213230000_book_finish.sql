-- Up Migration

-- T11: finishing a book, with an optional star rating and short review (FR-BOOK-006).
ALTER TABLE books
  ADD COLUMN rating smallint CHECK (rating BETWEEN 1 AND 5),
  -- NFR-SEC-004: a review has at most 500 characters.
  ADD COLUMN review text CHECK (char_length(review) BETWEEN 1 AND 500),
  -- Only a finished book has a rating or review; un-finishing removes them.
  ADD CONSTRAINT rated_when_finished CHECK (status = 'finished' OR (rating IS NULL AND review IS NULL));

-- FR-SEASON-002: a season's books are found by when they were finished.
CREATE INDEX books_finished ON books (user_id, finished_at DESC) WHERE status = 'finished';

-- Down Migration

DROP INDEX books_finished;
ALTER TABLE books DROP CONSTRAINT rated_when_finished, DROP COLUMN review, DROP COLUMN rating;
