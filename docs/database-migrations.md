# Database migrations

## How the schema is kept up to date

| Where | Setting | What happens on start |
|---|---|---|
| Local / Docker dev | default | TypeORM **auto-sync** makes the tables match the entities. No migrations run. |
| Production (`NODE_ENV=production`) or `DB_SYNCHRONIZE=false` | auto-sync off | Every migration in `src/database/migrations` that hasn't run yet **runs on start**. |

`1796776964588-InitialSchema` creates the whole schema (33 tables) on an empty database.
On a database that auto-sync already built, it sees the `payments` table, changes nothing,
and is recorded as done, so existing data is kept.

## When you change an entity

Auto-sync updates your local database, but production needs a migration. Generate it
against a database that has the previous schema, read it, and commit it with the entity change:

    npm run migration:generate -- src/database/migrations/AddSomething   # diff entities vs. the database
    npm run migration:run                                                 # apply pending migrations
    npm run migration:show                                                # what has run
    npm run migration:revert                                              # undo the last one

Inside Docker, run them in the API container, e.g.

    docker exec -w /usr/src/app tu_casa_be-api-1 npm run migration:show

Tip: generate against a scratch database built from the migrations (not your auto-synced dev
database, which already matches the entities):

    docker exec tu_casa_be-postgres-1 psql -U postgres -c "create database tu_casa_scratch"
    docker exec -w /usr/src/app -e POSTGRESQL_DATABASE=tu_casa_scratch tu_casa_be-api-1 npm run migration:run
    docker exec -w /usr/src/app -e POSTGRESQL_DATABASE=tu_casa_scratch tu_casa_be-api-1 \
      npm run migration:generate -- src/database/migrations/AddSomething

`migration:generate` saying "No changes in database schema were found" means the database
already matches the entities.

## Production database built by an older auto-sync

If production was ever auto-synced from older code, `InitialSchema` will mark itself as done
but won't add what is newer than that database. Compare first: point `POSTGRESQL_*` at a copy
of it and run `npm run migration:generate -- src/database/migrations/CatchUp`, then review and
commit the result.
