# Stage 3 rehearsal

This rehearses the subscription import on an isolated copy of the verified
backup. It does not merge, deploy, restart production, write to the production
databases, send Telegram, or call production APIs. The pull-request commits
are checked out under `/root/rehearsal`, never inside `/opt/control` or
`/opt/hermes`.

Set `CONTROL_COMMIT` and `HERMES_COMMIT` to the commits named in the stage 3
instructions before running anything. `scripts/stage3-rehearsal.sh checkout`
stops if those hashes are not the commits it fetched.

## What the import does

The Prisma migration `prisma/migrations/20261217120000_subscriptions/migration.sql`
adds `User.privacyMode` and the empty `Subscription` table. It does not change
machines, proxies, drafts, servers, or Dolphin accounts.

Hermes `scripts/rehearse_sqlite_migrate.py` applies migration `m004` on the
SQLite copy. That creates `vm_control_links` and `subscription_create_intents`.
It refuses a database older than the proxy-sync schema, and it refuses the
production file `/var/lib/hermes-relay/hermes.db`. Expiration rows and
`sent_reminders` stay unchanged.

`scripts/rehearse-subscription-import.ts --dry-run` prints counts only. With
`--apply` it calls `importHermesRow` for the planned rows.

| Existing record | Rehearsal result |
| --- | --- |
| 17 active inventory-linked proxies | Skipped. `Proxy` rows stay unchanged. |
| 1 active HermesProxyDraft | Skipped. The draft row stays unchanged. |
| 11 archived inventory-linked proxies | Skipped. Archive history stays on the Hermes row and is not copied into `Subscription`. |
| 32 archived Hermes-only proxies | Imported as `PROXY_RECORD` / `ARCHIVED`. They are not inventory proxies, so this does not create a second inventory subscription. |
| 10 active devices | Imported as `DEVICE`. |
| 11 active domains | Imported as `DOMAIN`. |
| 2 active Hermes servers | Imported as `SERVER` with `serverId` null. |
| 1 active Hermes subscription | Imported as `GENERIC` with `dolphinAccountId` null. |
| 1 active other item | Imported as `OTHER`. |
| 13 Dolphin accounts, 1 retired | Not modified and not linked. The report counts how many are attached to a machine, how many purchased VM proxies, and how many have a current connection proxy. |
| 160 sent reminders | Not modified. The importer opens SQLite read-only. |

Server and Dolphin name matches are counts in the report. A match does not
write either foreign key. The second apply must create nothing.

The dry-run stops the later apply unless the counts above match. Review
`duplicateNameGroups`, `serverAssociations.uniqueNameMatches`, and the Dolphin
relationship counts before applying. Those fields describe the data; they do
not change it.

## PostgreSQL isolation

The default Postgres image entrypoint is not used. The script initializes a
fresh data directory with `initdb`, starts `postgres:16-alpine` with
`unix_socket_directories` empty, and does not publish a port. The database
listens on the container address so the migration container can reach it, but
only on the internal Docker network `rehearsal-net`. That network has no route
to the host, the production Compose network, or the internet.

`npm ci` and the `aiosqlite` install run in separate containers. They can
reach their package registries. They do not receive the database URL, the
backup, or a production token. The migration and import containers then join
only `rehearsal-net`.

## Commands

Run as root on the production host. The first block only reads `/opt/control`
and `/opt/hermes` to learn their remote URLs. It fetches into `/root/rehearsal`.

```bash
export CONTROL_COMMIT='replace-with-the-reviewed-control-commit'
export HERMES_COMMIT='replace-with-the-reviewed-hermes-commit'
export GIT_TERMINAL_PROMPT=0
install -d -m 700 /root/rehearsal /root/rehearsal/src
git -C /opt/control rev-parse --is-inside-work-tree >/dev/null
git -C /opt/hermes rev-parse --is-inside-work-tree >/dev/null
control_origin="$(git -C /opt/control remote get-url origin)"
hermes_origin="$(git -C /opt/hermes remote get-url origin)"
case "$control_origin$hermes_origin" in
  *://*:*@*) echo "Refusing a remote URL that contains credentials" >&2; exit 1 ;;
esac
git init /root/rehearsal/src/control
git -C /root/rehearsal/src/control remote add origin "$control_origin"
git -C /root/rehearsal/src/control fetch origin cursor/central-subscriptions-b3b7
git -C /root/rehearsal/src/control checkout --detach "$CONTROL_COMMIT"
git init /root/rehearsal/src/hermes
git -C /root/rehearsal/src/hermes remote add origin "$hermes_origin"
git -C /root/rehearsal/src/hermes fetch origin cursor/central-subscriptions-b3b7
git -C /root/rehearsal/src/hermes checkout --detach "$HERMES_COMMIT"
test "$(git -C /root/rehearsal/src/control rev-parse HEAD)" = "$CONTROL_COMMIT"
test "$(git -C /root/rehearsal/src/hermes rev-parse HEAD)" = "$HERMES_COMMIT"
unset control_origin hermes_origin
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh checkout
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh install
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh restore
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh migrate-sqlite
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh migrate-postgres
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh dry-run
```

Read the dry-run JSON. It is safe to copy: it has counts, not names. Then:

```bash
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh apply first
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh apply second
```

The first apply creates 57 subscriptions. The second reports 57 already
linked, 0 created, and 0 conflicts. Proxy, draft, reminder, server-link, and
Dolphin-link checks must pass.

`checkout` has to be available before the script exists. Use the checkout
commands in the stage 3 instructions, then run the script from the commit it
checked out.

## Cleanup

This removes only the rehearsal containers, the internal network, and
`/root/rehearsal`. It checks that the verified backup directory is still
present and does not delete it.

```bash
bash /root/rehearsal/src/control/scripts/stage3-rehearsal.sh cleanup
```

If cleanup has already removed the script, the same limits are:

```bash
test "$(docker inspect -f '{{.Name}}' rehearsal-pg)" = "/rehearsal-pg"
docker rm -f rehearsal-pg
docker network rm rehearsal-net
rm -rf /root/rehearsal
test -d /root/backups/vmcontrol-hermes/20261217T132431Z-t6_t67kg
```

Do not remove `control-db-1`, `hermes-relay.service`, or anything under
`/root/backups/vmcontrol-hermes`.
