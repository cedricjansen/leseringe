-- Up Migration

-- T66: covers photographed by readers (FR-BOOK-018), re-encoded and stripped (NFR-SEC-010).
CREATE TABLE cover_photos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Who took it; it goes with their account.
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- A JPEG made by the server; never the uploaded file itself.
  image      bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 500000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cover_photos_user_id ON cover_photos (user_id);

-- A book names its photo as "photo:<id>", where it otherwise names a book service's cover.
ALTER TABLE books DROP CONSTRAINT books_cover_url_check;
ALTER TABLE books ADD CONSTRAINT books_cover_url_check CHECK (
  cover_url ~ '^https://covers\.openlibrary\.org/b/id/[1-9][0-9]{0,11}-M\.jpg$'
  OR cover_url ~ '^https://books\.google\.com/books/content\?id=[A-Za-z0-9_-]{6,20}&printsec=frontcover&img=1&zoom=1&source=gbs_api$'
  OR cover_url ~ '^photo:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
);
CREATE INDEX books_cover_photo ON books (cover_url) WHERE cover_url LIKE 'photo:%';
CREATE INDEX reading_list_cover_photo ON reading_list (cover_url) WHERE cover_url LIKE 'photo:%';

-- Down Migration

DROP INDEX reading_list_cover_photo;
DROP INDEX books_cover_photo;
UPDATE reading_list SET cover_url = NULL WHERE cover_url LIKE 'photo:%';
UPDATE books SET cover_url = NULL WHERE cover_url LIKE 'photo:%';
ALTER TABLE books DROP CONSTRAINT books_cover_url_check;
ALTER TABLE books ADD CONSTRAINT books_cover_url_check CHECK (
  cover_url ~ '^https://covers\.openlibrary\.org/b/id/[1-9][0-9]{0,11}-M\.jpg$'
  OR cover_url ~ '^https://books\.google\.com/books/content\?id=[A-Za-z0-9_-]{6,20}&printsec=frontcover&img=1&zoom=1&source=gbs_api$'
);
DROP TABLE cover_photos;
