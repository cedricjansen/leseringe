-- Up Migration

-- T52, FR-BOOK-017, FR-STATS-002: how many pages a book has: from the book services, else entered
-- by the reader. Books added before may have none; the server looks those up (pages.ts).
ALTER TABLE books
  ADD COLUMN pages integer CHECK (pages BETWEEN 1 AND 20000);

-- Down Migration

ALTER TABLE books DROP COLUMN pages;
