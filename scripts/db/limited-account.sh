#!/bin/sh
# Gives the server its own database account. It owns TuCasa's tables, so it can use them and run
# migrations, but it isn't an administrator and can't open any other database here.
# Runs by itself when the database is first made. Safe to run again at any time:
#   docker compose exec postgres sh /docker-entrypoint-initdb.d/limited-account.sh
set -eu
: "${APP_DB_USER:?}" "${APP_DB_PASSWORD:?}" "${POSTGRES_USER:=postgres}" "${POSTGRES_DB:=$POSTGRES_USER}"
if [ "$APP_DB_USER" = "$POSTGRES_USER" ]; then
  echo "The server's account must not be the administrator's" >&2
  exit 1
fi

# The password goes in through the environment, so it isn't in the list of running programs.
psql -v ON_ERROR_STOP=1 -q -1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f - <<'SQL'
\getenv app APP_DB_USER
\getenv password APP_DB_PASSWORD
SET LOCAL lock_timeout = '15s';
SET LOCAL client_min_messages = warning;

SELECT format('CREATE ROLE %I', :'app') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app') \gexec
ALTER ROLE :"app" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'password';

-- Only this database. By default Postgres lets every account open every database.
SELECT format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', datname) FROM pg_database WHERE datname <> 'template0' \gexec
-- CREATE lets migrations add the extensions Postgres counts as safe.
SELECT format('GRANT CONNECT, TEMPORARY, CREATE ON DATABASE %I TO %I', current_database(), :'app') \gexec
GRANT USAGE, CREATE ON SCHEMA public TO :"app";

-- Tables, views and their own counters, then other counters, types and functions. What belongs to an extension stays as it is.
SELECT format('ALTER %s %s OWNER TO %I', CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END, c.oid::regclass, :'app')
  FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'S') AND pg_get_userbyid(c.relowner) <> :'app'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('e', 'a', 'i') AND (d.deptype = 'e' OR c.relkind = 'S'))
 ORDER BY c.relkind = 'S' \gexec
SELECT format('ALTER TYPE %s OWNER TO %I', t.oid::regtype, :'app')
  FROM pg_type t
 WHERE t.typnamespace = 'public'::regnamespace AND t.typtype IN ('e', 'd') AND pg_get_userbyid(t.typowner) <> :'app'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e') \gexec
SELECT format('ALTER ROUTINE %s OWNER TO %I', p.oid::regprocedure, :'app')
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace AND pg_get_userbyid(p.proowner) <> :'app'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e') \gexec
SQL
echo "The server's database account, $APP_DB_USER, is ready."
