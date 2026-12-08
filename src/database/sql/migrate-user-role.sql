-- One-off migration: fold "userRole" into better-auth's "role" column.
--
-- Run this BEFORE starting the version of the API that removes userRole.
-- With synchronize: true, TypeORM drops the "userRole" column on startup,
-- so the data has to be copied first.
--
--   psql "$DATABASE_URL" -f src/database/sql/migrate-user-role.sql

BEGIN;

-- 1. Admins: only users whose better-auth role is already 'admin' stay admin.
--    "userRole" = 'admin' is deliberately NOT promoted, because anyone could
--    set it at signup. Check who that would have been before running:
--    SELECT id, email, role, "userRole" FROM "user" WHERE "userRole" = 'admin';
--    Promote real admins by hand: UPDATE "user" SET role = 'admin' WHERE id = '...';

-- 2. Users with a landlord profile: agency -> agent, otherwise landlord.
UPDATE "user" u
SET role = CASE WHEN l.type = 'agency' THEN 'agent' ELSE 'landlord' END
FROM landlord l
WHERE l."userId" = u.id
  AND u.role <> 'admin';

-- 3. Everyone else becomes a tenant (replaces the old default 'user').
UPDATE "user"
SET role = 'tenant'
WHERE role NOT IN ('admin', 'landlord', 'agent');

ALTER TABLE "user" ALTER COLUMN role SET DEFAULT 'tenant';

COMMIT;
