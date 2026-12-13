-- Up Migration

-- T19: push notifications (FR-NOTIF-001). One row per device that turned them on.
CREATE TABLE push_subscriptions (
  -- The push service's address for this device; it is how the device is told apart.
  endpoint text PRIMARY KEY CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 1000),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- The device's keys: messages are encrypted for it alone (RFC 8291).
  p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  -- The language the device's texts are written in.
  language text NOT NULL CHECK (language IN ('en', 'de')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

-- What a person wants to hear about; without a row, everything.
CREATE TABLE notification_settings (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  reactions boolean NOT NULL DEFAULT true,
  finished boolean NOT NULL DEFAULT true,
  started boolean NOT NULL DEFAULT true
);

-- Down Migration

DROP TABLE notification_settings;
DROP TABLE push_subscriptions;
