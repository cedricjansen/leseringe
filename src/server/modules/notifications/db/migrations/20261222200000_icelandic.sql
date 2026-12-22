-- Up Migration

-- T63, NFR-I18N-004: a device's notifications may also be written in Icelandic.
ALTER TABLE push_subscriptions DROP CONSTRAINT push_subscriptions_language_check;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_language_check CHECK (language IN ('en', 'de', 'es', 'is'));

-- Down Migration

UPDATE push_subscriptions SET language = 'en' WHERE language = 'is';
ALTER TABLE push_subscriptions DROP CONSTRAINT push_subscriptions_language_check;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_language_check CHECK (language IN ('en', 'de', 'es'));
