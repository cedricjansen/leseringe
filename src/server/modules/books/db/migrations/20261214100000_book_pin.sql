-- Up Migration

-- T23: where the reader put the book's pin on the map (FR-MAP-006); none means the automatic place.
ALTER TABLE books
  ADD COLUMN pin_lon double precision CHECK (pin_lon BETWEEN -180 AND 180),
  ADD COLUMN pin_lat double precision CHECK (pin_lat BETWEEN -90 AND 90),
  ADD CONSTRAINT pin_complete CHECK ((pin_lon IS NULL) = (pin_lat IS NULL)),
  ADD CONSTRAINT pin_needs_country CHECK (pin_lon IS NULL OR country IS NOT NULL);

-- Down Migration

ALTER TABLE books DROP CONSTRAINT pin_needs_country, DROP CONSTRAINT pin_complete, DROP COLUMN pin_lat, DROP COLUMN pin_lon;
