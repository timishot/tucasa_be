# Database migrations

## How the schema is kept up to date

| Where | Setting | What happens on start |
|---|---|---|
| Everywhere, local Docker included | default | Every migration in `src/database/migrations` that hasn't run yet **runs on start**. |
| Throwaway databases only | `DB_SYNCHRONIZE=true` (ignored in production) | TypeORM auto-sync makes the tables match the entities. It leaves out what only the migrations add, such as `user.deletedAt`, so some pages fail. |

The server uses its own database account, `tucasa_app`. It owns TuCasa's tables, so migrations run, but it isn't an
administrator and can't open the other databases. `scripts/db/limited-account.sh` sets it up when the database is first
made. Run it again after making tables by hand as `postgres`, or after changing `DEV_APP_DB_PASSWORD` in `.env`:

    docker compose up -d postgres
    docker compose exec postgres sh /docker-entrypoint-initdb.d/limited-account.sh
    docker compose up -d api

A local database built by auto-sync (before 24 December 2026) can't take the newer
migrations: the server stops with `type "viewings_status_enum" already exists`. If you don't
need what's in it, start again with an empty one. The last step also installs any new packages:

    docker compose stop api
    docker exec tu_casa_be-postgres-1 psql -U postgres -c "alter database tu_casa_dev rename to tu_casa_dev_old"
    docker exec tu_casa_be-postgres-1 psql -U postgres -c "create database tu_casa_dev"
    docker compose exec postgres sh /docker-entrypoint-initdb.d/limited-account.sh
    docker compose up -d --build -V api

`1796776964588-InitialSchema` creates the whole schema (33 tables) on an empty database.
On a database that auto-sync already built, it sees the `payments` table, changes nothing,
and is recorded as done, so existing data is kept.

## When you change an entity

Every change needs a migration, or the tables won't have it. Generate it
against a database that has the previous schema, read it, and commit it with the entity change.

**Never generate straight into `src/database/migrations`.** The dev server runs any file that appears there within
seconds, before you have read it. The file also lists every other difference from the entities, and can drop columns
and links that are still used. Save it in `/tmp`, keep only the lines you meant, then move it in:

    npm run migration:generate -- /tmp/AddSomething                       # diff entities vs. the database
    npm run migration:run                                                 # apply pending migrations
    npm run migration:show                                                # what has run
    npm run migration:revert                                              # undo the last one

Inside Docker, run them in the API container, e.g.

    docker exec -w /usr/src/app tu_casa_be-api-1 npm run migration:show

Tip: to try it away from your own data, use a scratch database built from the migrations:

    docker exec tu_casa_be-postgres-1 psql -U postgres -c "create database tu_casa_scratch owner tucasa_app"
    docker exec -w /usr/src/app -e POSTGRESQL_DATABASE=tu_casa_scratch tu_casa_be-api-1 npm run migration:run
    docker exec -w /usr/src/app -e POSTGRESQL_DATABASE=tu_casa_scratch tu_casa_be-api-1 \
      npm run migration:generate -- /tmp/AddSomething
    docker exec tu_casa_be-api-1 sh -c 'cat /tmp/*-AddSomething.ts'

`migration:generate` saying "No changes in database schema were found" means the database
already matches the entities.

## Production database built by an older auto-sync

If production was ever auto-synced from older code, `InitialSchema` will mark itself as done
but won't add what is newer than that database. Compare first: point `POSTGRESQL_*` at a copy
of it and run `npm run migration:generate -- /tmp/CatchUp`, then review it, move it
in and commit it.
