-- Up Migration

-- T40, NFR-I18N-003: a device's notifications may also be written in Spanish (Mexico).
ALTER TABLE push_subscriptions DROP CONSTRAINT push_subscriptions_language_check;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_language_check CHECK (language IN ('en', 'de', 'es'));

-- Down Migration

UPDATE push_subscriptions SET language = 'en' WHERE language = 'es';
ALTER TABLE push_subscriptions DROP CONSTRAINT push_subscriptions_language_check;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_language_check CHECK (language IN ('en', 'de'));
