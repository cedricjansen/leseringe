-- Up Migration

-- T33, FR-PAGE-002, FR-PAGE-007: the ISBN a book was started with (from the search), when known;
-- digits only, 10 or 13 (an ISBN-10 may end in X).
ALTER TABLE books
  ADD COLUMN isbn text CHECK (isbn ~ '^([0-9]{9}[0-9X]|[0-9]{13})$');

CREATE INDEX books_isbn ON books (isbn) WHERE isbn IS NOT NULL;

-- FR-PAGE-002: details from the book services, kept for a while so a page does not ask each time.
-- Keyed by "isbn:<digits>" or "title:<cleaned title>|<cleaned author>"; public book data only.
CREATE TABLE book_details (
  key        text PRIMARY KEY CHECK (length(key) <= 600),
  details    jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE book_details;
DROP INDEX books_isbn;
ALTER TABLE books DROP COLUMN isbn;
