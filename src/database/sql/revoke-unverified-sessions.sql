-- One-off: sign out accounts whose email isn't verified.
--
-- The API now refuses to create sessions for unverified accounts, but
-- sessions created before that change keep working until they expire.
-- Run once when deploying that change:
--
--   psql "$DATABASE_URL" -f src/database/sql/revoke-unverified-sessions.sql

BEGIN;

DELETE FROM session
WHERE "userId" IN (SELECT id FROM "user" WHERE "emailVerified" = false)
  AND "impersonatedBy" IS NULL;

COMMIT;
