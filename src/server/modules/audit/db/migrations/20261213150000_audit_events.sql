-- Up Migration

-- NFR-LOG-003: time, random actor ID, action, target ID, result and request ID. Nothing else.
-- actor_id has no foreign key: events outlive accounts and keep only the random ID (FR-ACC-001).
CREATE TABLE audit_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  time       timestamptz NOT NULL DEFAULT now(),
  actor_id   uuid,
  action     text NOT NULL CHECK (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' AND char_length(action) <= 80),
  target_id  uuid,
  result     text NOT NULL CHECK (result IN ('allowed', 'denied', 'failed')),
  request_id uuid NOT NULL
);
CREATE INDEX audit_events_time ON audit_events (time);

-- NFR-LOG-005: events can only be added. The only removal allowed is of events older than
-- 12 months, done by the daily retention job.
CREATE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.time < now() - interval '12 months' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Audit events can only be added.' USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();

CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_append_only();

-- Down Migration

DROP TABLE audit_events;
DROP FUNCTION audit_events_append_only();
