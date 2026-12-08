-- One-off migration: agency landlords stop using the `agent` role.
--
-- `agent` now means a property agent (a TuCasa caretaker or a landlord's
-- personal agent) who works on other people's properties from the agent
-- subdomain. A landlord whose profile type is 'agency' is a landlord:
-- the agency is recorded on landlord.type, not on the user's role.
--
-- Run once, before or right after deploying the API that stops setting
-- role = 'agent' for agency profiles:
--
--   psql "$DATABASE_URL" -f src/database/sql/agency-landlords-to-landlord.sql
--
-- Check who it will change first:
--   SELECT u.id, u.email FROM "user" u JOIN landlord l ON l."userId" = u.id
--   WHERE u.role = 'agent';

BEGIN;

UPDATE "user" u
SET role = 'landlord'
FROM landlord l
WHERE l."userId" = u.id
  AND u.role = 'agent';

COMMIT;
