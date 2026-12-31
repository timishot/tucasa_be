# The production copy on this computer

`https://tucasa.local` is a rehearsal for going live. It runs beside `https://dev.tucasa.local`
and shares nothing with it but Traefik, which answers for both.

| | Dev | Production copy |
|---|---|---|
| Set-up | `compose.yaml`, `.env` | `compose.prod.yaml`, `.env.prod` |
| Database | `tu_casa_dev`, port 5433 | `tu_casa_prod`, port 5434, in its own Postgres |
| Photos and IDs | `s3.dev.tucasa.local` | `s3.tucasa.local`, in its own MinIO |
| Code | Whatever is in the folders, as you save | A finished build. It changes only when you update it |
| Sign-in cookie | `better-auth` | `tucasa` (`COOKIE_PREFIX`) |

Both files with secrets stay out of git. Dev has to be running, because its Traefik opens the door.

## Once per computer

Add the addresses, which needs your computer password:

    echo "127.0.0.1 tucasa.local admin.tucasa.local agent.tucasa.local api.tucasa.local s3.tucasa.local" | sudo tee -a /etc/hosts

If `getent hosts tucasa.local` then finds nothing while `admin.tucasa.local` works, the computer is asking
the network for short `.local` names before it reads that file. Put `files` first and restart the browser:

    sudo sed -i.bak 's/^hosts: mymachines mdns_minimal/hosts: mymachines files mdns_minimal/' /etc/nsswitch.conf

Make the certificate, and list it in `.config/local/dynamic.yaml`:

    cd .config/local/certs && mkcert -cert-file tucasa.local.pem -key-file tucasa.local-key.pem tucasa.local "*.tucasa.local"

## Update it to the code you have now

This builds what is in this folder and in the website folder (`WEBSITE_DIR` in `.env.prod`), so check
both are on the branch you want first. New migrations run when the server starts.

    docker compose -f compose.prod.yaml --env-file .env.prod up -d --build

## The server's database account

The server logs in as `tucasa_app`. It owns TuCasa's tables but isn't an administrator, and never gets the
administrator's password (`POSTGRESQL_PASSWORD`). A new database gets the account by itself. For one made before
1 January 2027, or to change the account's password, back up, put a new `APP_DB_PASSWORD` in `.env.prod`
(`openssl rand -hex 24` makes one), then:

    docker compose -f compose.prod.yaml --env-file .env.prod up -d prod-postgres --wait
    docker compose -f compose.prod.yaml --env-file .env.prod exec prod-postgres sh /docker-entrypoint-initdb.d/limited-account.sh
    docker compose -f compose.prod.yaml --env-file .env.prod up -d --build

## The first super admin

Asks for a name, email and password. It refuses once there is a super admin, who invites everyone else.

    docker exec -it tucasa_prod-prod-api-1 node scripts/create-super-admin.mjs

## Documents sent before they were private

Moves them to the private store and deletes the old copies. The first line only counts them; the second does it. Back up first.

    docker exec tucasa_prod-prod-api-1 node scripts/move-documents.mjs
    docker exec tucasa_prod-prod-api-1 node scripts/move-documents.mjs --move

## Stop it, start it, read its log

    docker compose -f compose.prod.yaml --env-file .env.prod stop
    docker compose -f compose.prod.yaml --env-file .env.prod up -d
    docker logs -f tucasa_prod-prod-api-1

Never add `-v` to `down`: that deletes the production database and photos.

## Before real people use TuCasa

This copy opens only on this computer. Going live also needs online hosting, a real domain, a database
with backups, live Paystack keys, a working email password, and `TWILIO_FROM` for texts.
