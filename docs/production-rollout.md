# Production rollout

This is the only deployment procedure for the subscription release. It has not
been executed on the production server. Do not start it until both pull
requests are merged and the checks below pass.

Nothing in this document prints a credential. Do not add `git clean -fd`,
`git reset --hard`, `docker compose down -v`, or a Docker prune. The
untracked `/opt/control/deploy/` directory, both `.env` files, Docker volumes,
PostgreSQL data, `/var/lib/hermes-relay/hermes.db`, Caddy certificates, and
the host AppArmor profile stay in place.

The 17 December 2026 backup remains at
`/root/backups/vmcontrol-hermes/20261217T132431Z-t6_t67kg`. Do not delete or
overwrite it. Its dry run is already accepted. Take a new backup immediately
before changing production.

## What is new

No new application secret is required.

| Variable | Where | Required |
| --- | --- | --- |
| `HERMES_SYNC_TOKEN` | VM Control `.env`, already used by proxy sync | Existing |
| `VM_CONTROL_URL`, `VM_CONTROL_TOKEN` | Hermes `.env`, already used by proxy sync | Existing |
| `CHECKPOINT_DISABLE=1` | Image and Compose `app` service. Stops Prisma from opening its checkpoint socket | Set by this release |
| `DOCKER_APPARMOR_PROFILE=control-docker` | Host shell and `compose.apparmor.yml` only. Not read by the application | Required on this production host for a new container; leave unset where the profile is not loaded |

`control-app-1`, `control-db-1`, and `control-caddy-1` already use the loaded
profile `control-docker`. Do not change `/etc/apparmor.d/control-docker`, do
not set `apparmor=unconfined`, and do not use a privileged container.
`docker exec` cannot take a security option; the container already has the
profile. `docker build` does not receive the runtime profile. Prisma
generation during the image build uses `CHECKPOINT_DISABLE=1` instead.

A requested profile that is not loaded is an error. `unconfined` is refused.

## A. Pre-deployment checks

Run this on the production host before changing either checkout.

```bash
cd /opt/control
git status --short
git rev-parse HEAD
git branch --show-current
cd /opt/hermes
git status --short
git rev-parse HEAD
git branch --show-current
```

VM Control may show an untracked `deploy/` directory. Hermes was clean at the
last inventory. Stop if either checkout has modifications to tracked files.
The expected production commits before this release are
`9742c1a2e692e51b49448e67366921fed76dec31` and
`675907c9c2edc13d7edcb802a5ea05f097fc9857`.

```bash
curl -fsS http://127.0.0.1:3001/api/health
docker inspect -f '{{.Name}} {{.State.Status}} {{.AppArmorProfile}}' \
  control-app-1 control-db-1 control-caddy-1
systemctl is-active hermes-relay.service
systemctl --no-pager --lines=20 status hermes-relay.service
df -h / /opt /var/lib /root
docker image inspect node:22-bookworm --format '{{.Id}}'
docker image inspect postgres:16-alpine --format '{{.Id}}'
```

All three containers must report `control-docker`. The health response is
`{"ok":true,"db":"up"}` without a connection string. Confirm at least several
gigabytes free; the earlier host had about 13 GB.

```bash
cd /opt/control
for name in POSTGRES_PASSWORD SESSION_SECRET APP_URL HERMES_SYNC_TOKEN; do
  grep -q "^${name}=." .env && echo "$name=present" || echo "$name=MISSING"
done
cd /opt/hermes
for name in BOT_TOKEN VM_CONTROL_URL VM_CONTROL_TOKEN HERMES_DATABASE_PATH; do
  grep -q "^${name}=." .env && echo "$name=present" || echo "$name=MISSING"
done
export DOCKER_APPARMOR_PROFILE=control-docker
sh scripts/check-docker-apparmor.sh
```

The variable check prints `present` or `MISSING`. It does not print values.
`check-docker-apparmor.sh` must end with `named_profile_socket=ok`. On this
host, `default_profile_socket=denied` is the expected AppArmor result and is
not a failure. Abort if the named-profile test fails.

The check script lives in the VM Control pull request. Run it from that
checkout after fetching the release, or copy the two scripts to a temporary
directory. Do not copy them into `/opt/control` before the git update.

## B. Fresh production backup

Keep the December backup. Create a new directory. This section reads
production data and writes only under the new backup directory.

```bash
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup=/root/backups/vmcontrol-hermes/${stamp}-pre-subscriptions
mkdir -p "$backup/config"
chmod 700 "$backup"
cd /opt/control
{
  echo "control $(git rev-parse HEAD)"
  echo "hermes $(git -C /opt/hermes rev-parse HEAD)"
  docker inspect -f '{{.Name}} {{.Image}}' control-app-1 control-db-1 control-caddy-1
  docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' control-app-1
} > "$backup/versions.txt"
cp -a docker-compose.yml Dockerfile .env.example "$backup/config/" || true
cp -a deploy "$backup/config/deploy" 2>/dev/null || true
cp -a /opt/hermes/.env "$backup/config/hermes.env"
cp -a /opt/hermes/deploy "$backup/config/hermes-deploy"
cp -a /opt/control/.env "$backup/config/control.env"
chmod 600 "$backup/config/hermes.env" "$backup/config/control.env"
```

Stop Hermes only for the SQLite copy, then start it again so the image build
does not extend the outage. PostgreSQL is dumped with `pg_dump`, which is a
consistent snapshot while VM Control stays up.

```bash
systemctl stop hermes-relay.service
sqlite3 /var/lib/hermes-relay/hermes.db ".backup '$backup/hermes.db'"
systemctl start hermes-relay.service
systemctl is-active hermes-relay.service
sqlite3 "$backup/hermes.db" "PRAGMA integrity_check;"
sqlite3 "$backup/hermes.db" \
  "SELECT 'expiration_items', count(*) FROM expiration_items
   UNION ALL SELECT 'sent_reminders', count(*) FROM sent_reminders;"
```

`integrity_check` must print `ok`. Record the two counts. The December backup
had 86 items and 160 reminders; the live database may have changed.

```bash
cd /opt/control
config_files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' control-app-1)
export COMPOSE_FILE=$(printf '%s' "$config_files" | tr ',' ':')
export COMPOSE_PROJECT_NAME=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' control-app-1)
docker compose exec -T db sh -c 'pg_dump --format=custom --no-owner --file=/tmp/pre-subscriptions.dump --username="$POSTGRES_USER" "$POSTGRES_DB"'
docker cp control-db-1:/tmp/pre-subscriptions.dump "$backup/postgres.dump"
docker compose exec -T db rm -f /tmp/pre-subscriptions.dump
chmod 600 "$backup/postgres.dump"
(cd "$backup" && sha256sum postgres.dump hermes.db config/control.env config/hermes.env > SHA256SUMS)
```

Verify the dump in a throwaway container. This does not replace the production
volume.

```bash
docker run --rm --network none \
  --security-opt apparmor=control-docker --user postgres \
  --tmpfs /tmp:rw,nosuid,nodev,size=1g,mode=1777 \
  -v "$backup/postgres.dump":/backup/postgres.dump:ro \
  --entrypoint /bin/sh postgres:16-alpine -c '
set -eu
pw=$(mktemp)
printf x > "$pw"
data=$(mktemp -d)/data
initdb -D "$data" -U bootstrap --auth-host=trust --pwfile="$pw" >/dev/null
rm -f "$pw"
postgres -D "$data" -p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories= >/tmp/postgres.log 2>&1 &
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -qAt -c "select 1" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -q -c "CREATE DATABASE backup_check;"
pg_restore -h 127.0.0.1 -p 54329 -U bootstrap -d backup_check --no-owner --no-privileges --exit-on-error /backup/postgres.dump
psql -h 127.0.0.1 -p 54329 -U bootstrap -d backup_check -qAt -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = '\''public'\'';"
'
```

The last number is the public table count. The December database had 21
public tables and no `Subscription` table. Do not continue if restore fails.
Confirm `SHA256SUMS` matches a second `sha256sum -c SHA256SUMS` in `$backup`.

## C. Deployment order

VM Control is deployed first. The migration adds `User.privacyMode`, with
default false, and an empty `Subscription` table. The previous Hermes release
does not call the subscription API, and its proxy synchronization keeps
working against the new VM Control build. Hermes is updated second.

Hermes is stopped before the production import so a Telegram edit cannot
change SQLite while the importer is reading it, and so Hermes cannot pull a
partial subscription list. VM Control itself is briefly restarted by Compose.
Do not edit subscriptions in the VM Control UI from the restart until the
second import reports zero new rows.

SQLite migration `m004` adds `vm_control_links` and
`subscription_create_intents`. It does not rewrite reminder rows. Hermes
applies it on startup. Do not run `scripts/rehearse_sqlite_migrate.py`
against `/var/lib/hermes-relay/hermes.db`.

Order:

1. Build the VM Control image while both applications are still running.
2. Stop `hermes-relay.service`.
3. Recreate the VM Control app container. Startup runs `prisma migrate deploy`.
4. Dry-run the import. It does not insert subscriptions.
5. Apply the import. This writes PostgreSQL.
6. Apply it again. This writes again and must create nothing.
7. Update the Hermes checkout and start `hermes-relay.service`.
8. Resume normal use after the post-deploy checks.

```bash
cd /opt/control
git fetch origin
git merge --ff-only origin/main
docker inspect -f '{{.Image}}' control-app-1 > "$backup/app-image-id.txt"
docker inspect -f '{{.Config.Image}}' control-app-1 > "$backup/app-image-name.txt"
docker tag "$(cat "$backup/app-image-id.txt")" control-app:pre-subscriptions
export DOCKER_APPARMOR_PROFILE=control-docker
docker compose build app
```

Use the same `COMPOSE_FILE` and `COMPOSE_PROJECT_NAME` recorded from the
running container. If that compose file does not already set
`apparmor=control-docker` on `app`, `db`, and `caddy`, add only that
`security_opt` to the existing file. Do not remove Caddy or replace `deploy/`.
The image now supplies `CHECKPOINT_DISABLE=1`. Add that environment entry to
the existing app service only when the recreated container does not show it.

```bash
systemctl stop hermes-relay.service
docker compose up -d --no-deps app
curl -fsS http://127.0.0.1:3001/api/health
docker inspect -f '{{.Name}} {{.AppArmorProfile}}' control-app-1 control-db-1 control-caddy-1
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' control-app-1 | grep '^CHECKPOINT_DISABLE='
docker compose exec -T app ./node_modules/.bin/prisma migrate status
```

The three AppArmor values remain `control-docker`. Migrate status must show
`20261217120000_subscriptions` applied and no pending migration. The database
URL printed by Prisma names the host and database; it must not be copied into
a ticket with its password. Prisma does not print the password.

## D. Production subscription import

These commands use the live database. The dry run does not insert
subscriptions. Both `--apply` commands write subscriptions. SQLite is mounted
read-only and is not modified. The importer opens it with Node's read-only
flag. No Telegram message is sent.

Take the SQLite copy while Hermes is still stopped.

```bash
sqlite3 /var/lib/hermes-relay/hermes.db ".backup '$backup/import-hermes.db'"
sqlite3 "$backup/import-hermes.db" "PRAGMA integrity_check;"
chmod 444 "$backup/import-hermes.db"
items_before=$(sqlite3 "$backup/import-hermes.db" 'SELECT count(*) FROM expiration_items;')
reminders_before=$(sqlite3 "$backup/import-hermes.db" 'SELECT count(*) FROM sent_reminders;')
echo "items=$items_before reminders=$reminders_before"
```

Record the PostgreSQL counts before the import. `Subscription` exists and
should be empty unless an operator already created one.

```bash
cd /opt/control
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c "SELECT (SELECT count(*) FROM \"Subscription\"), (SELECT count(*) FROM \"Proxy\"), (SELECT count(*) FROM \"HermesProxyDraft\");"'
```

Dry run. This does not insert subscriptions.

```bash
docker compose run --rm --no-deps \
  -e CHECKPOINT_DISABLE=1 \
  -e NODE_OPTIONS=--experimental-sqlite \
  -v "$backup/import-hermes.db":/hermes/hermes.db:ro \
  app \
  node scripts/importer/rehearse-subscription-import.mjs \
    --sqlite /hermes/hermes.db --dry-run --production
```

Read `importCount`, the skipped proxy counts, `blockers`, and the unchanged
flags. The December rehearsal planned 57 imports, with 29 linked proxies
skipped and no blockers. Use the number in this report, not 57, if the live
data has changed. Stop if `blockers` is not empty, any unchanged flag is
false, or the command does not exit 0.

Apply. This modifies production PostgreSQL.

```bash
docker compose run --rm --no-deps \
  -e CHECKPOINT_DISABLE=1 \
  -e NODE_OPTIONS=--experimental-sqlite \
  -v "$backup/import-hermes.db":/hermes/hermes.db:ro \
  app \
  node scripts/importer/rehearse-subscription-import.mjs \
    --sqlite /hermes/hermes.db --apply --production
```

`outcomes.created` must equal the dry-run `importCount`.
`subscriptionsWithServer` and `subscriptionsWithDolphin` must be 0.
`proxiesUnchanged`, `draftsUnchanged`, and `sqliteUnchanged` must be true.

Idempotency. This also writes, and it must create nothing.

```bash
docker compose run --rm --no-deps \
  -e CHECKPOINT_DISABLE=1 \
  -e NODE_OPTIONS=--experimental-sqlite \
  -v "$backup/import-hermes.db":/hermes/hermes.db:ro \
  app \
  node scripts/importer/rehearse-subscription-import.mjs \
    --sqlite /hermes/hermes.db --apply --production
```

`outcomes.created` must be 0. `outcomes["already-linked"]` must equal the
first `importCount`. The subscription count must be unchanged from the first
apply.

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c "SELECT (SELECT count(*) FROM \"Subscription\"), (SELECT count(*) FROM \"Proxy\"), (SELECT count(*) FROM \"HermesProxyDraft\");"'
sqlite3 /var/lib/hermes-relay/hermes.db \
  "SELECT 'expiration_items', count(*) FROM expiration_items
   UNION ALL SELECT 'sent_reminders', count(*) FROM sent_reminders;"
sha256sum -c "$backup/SHA256SUMS"
```

Proxy and draft counts match the pre-import line. Reminder and item counts
match `items_before` and `reminders_before`. The backup checksum file still
matches. `sha256sum -c` reads the backup files, not the live databases.

## E. Post-deployment verification

Update Hermes while it is stopped, then start it.

```bash
cd /opt/hermes
git fetch origin
git merge --ff-only origin/main
systemctl start hermes-relay.service
systemctl is-active hermes-relay.service
journalctl -u hermes-relay.service -n 80 --no-pager
```

Startup applies the SQLite link tables and pulls subscriptions. A pull
attaches an imported row by `hermesItemId` and does not create a second local
row. Proxy rows stay on proxy synchronization.

```bash
curl -fsS http://127.0.0.1:3001/api/health
docker inspect -f '{{.Name}} {{.State.Status}} {{.AppArmorProfile}}' \
  control-app-1 control-db-1 control-caddy-1
docker compose logs --since 10m app
journalctl -u hermes-relay.service --since "10 min ago" --no-pager
```

In the browser, as an existing operator:

1. Sign in to VM Control.
2. Open the dashboard. Summary cards, virtual machines, proxies, renewals,
   server subscriptions, and Dolphin subscriptions render. Server and Dolphin
   sections list subscription categories. They do not require an inventory link.
3. Open subscriptions and confirm the imported rows are present. Upcoming
   renewals include the dated rows. Unknown dates stay blank.
4. Confirm an existing virtual machine and an existing proxy still open, and
   that proxy expiration dates were not changed by the import.

Manual synchronization, using one disposable name such as `deploy-check`:

1. Create it in VM Control as a generic subscription with a date about 30 days
   away. Wait for the Hermes pull. It appears once in Telegram.
2. Change that date in Telegram. VM Control shows the same date after the bot
   confirms the save. A failed VM Control request shows the sync-failed text
   and does not change the Telegram row.
3. Archive it in VM Control. The next pull archives the Telegram row.
4. Restore it in Telegram. VM Control shows it as active.
5. Rename it in Telegram, then confirm VM Control has one row with the new
   name rather than a second row.
6. Archive `deploy-check` when the check is finished.

Reminder scheduling stays on the existing Hermes interval. Previously sent
reminders remain on the same local id. Do not send a broadcast as part of
this check.

## F. Rollback

### Application rollback

Use this when the release should stop running and the imported subscription
rows can remain stored. The previous VM Control release ignores
`Subscription` and `privacyMode`. The previous Hermes release ignores the two
new SQLite tables. Proxy synchronization returns to the previous Hermes code.
This does not discard PostgreSQL or SQLite data.

```bash
systemctl stop hermes-relay.service
cd /opt/hermes
git switch --detach 675907c9c2edc13d7edcb802a5ea05f097fc9857
cd /opt/control
git switch --detach 9742c1a2e692e51b49448e67366921fed76dec31
docker tag control-app:pre-subscriptions "$(cat "$backup/app-image-name.txt")"
docker compose up -d --no-deps --no-build --force-recreate app
curl -fsS http://127.0.0.1:3001/api/health
systemctl start hermes-relay.service
systemctl is-active hermes-relay.service
docker inspect -f '{{.Name}} {{.AppArmorProfile}}' control-app-1 control-db-1 control-caddy-1
```

`git switch --detach` changes only the checked-out tracked files. It does not
delete `deploy/`, `.env`, volumes, or SQLite. If the recreated app does not
use the tagged image, build that detached commit with the same compose files
instead of deleting the volume. Do not run `prisma migrate reset`.

Changes made after deployment remain: new subscriptions, Telegram edits, and
ordinary inventory edits. The old applications simply do not surface the
subscription table.

### Database restoration

Restore a database only when the subscription import itself must be
discarded. Restoring replaces the whole PostgreSQL database or the whole
SQLite file with the backup. Every change made after that backup is lost,
including legitimate proxy, machine, and Telegram edits. Do not restore the
December backup if the newer pre-subscription backup is valid. Do not restore
merely to roll the applications back.

PostgreSQL restoration, only after stopping both writers:

```bash
systemctl stop hermes-relay.service
cd /opt/control
docker compose stop app
```

Create a new database from `$backup/postgres.dump` with `pg_restore` and point
the application at that database. Do not run `scripts/restore.sh` for this
backup: it expects a gzipped SQL file and prints `DATABASE_URL`. Do not delete
`vmcontrol_pgdata` and do not run `docker compose down -v`. After the
replacement database is in use, start the app from the selected git commit
and then start Hermes.

SQLite restoration, only when the live file itself is damaged:

```bash
systemctl stop hermes-relay.service
cp -a /var/lib/hermes-relay/hermes.db "$backup/hermes.db.replaced"
cp -a "$backup/hermes.db" /var/lib/hermes-relay/hermes.db
chown hermes:hermes /var/lib/hermes-relay/hermes.db
chmod 640 /var/lib/hermes-relay/hermes.db
sqlite3 /var/lib/hermes-relay/hermes.db "PRAGMA integrity_check;"
systemctl start hermes-relay.service
```

The copied-aside live file keeps any post-backup Telegram changes available
for manual recovery. Do not delete it.

After either rollback, repeat the health, AppArmor, login, proxy, and Hermes
service checks from section E.
