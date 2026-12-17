# Import rehearsal and deployment

The import reads a copy of Hermes SQLite and writes only the isolated
PostgreSQL database named in `DATABASE_URL`. It skips proxies that already
have a VM Control link, imports every other expiration row, and does not
attach subscriptions to servers or Dolphin accounts.

Do not point it at the production database or `/var/lib/hermes-relay/hermes.db`.
The commands refuse those targets. They do not send Telegram messages.

## Isolated dry run

Use a copy of the verified backup. PostgreSQL on this host needs a fresh data
directory, `initdb`, and `unix_socket_directories` left empty. Do not use the
default image entrypoint. Publish no port, or publish it only on `127.0.0.1`.

The SQLite copy must live under a directory named `rehearsal`. The import
reads that copy. It does not need the Hermes link-table migration; run
`scripts/rehearse_sqlite_migrate.py` on the same copy before starting the new
Hermes release.

```bash
export DATABASE_URL='postgresql://rehearsal:PASSWORD@127.0.0.1:54329/vmcontrol_rehearsal'
export NODE_OPTIONS='--experimental-sqlite'
sh scripts/stage3-rehearsal.sh --sqlite /root/rehearsal/hermes.db --dry-run
```

The JSON report contains counts only. Read it before applying:

```bash
sh scripts/stage3-rehearsal.sh --sqlite /root/rehearsal/hermes.db --apply
sh scripts/stage3-rehearsal.sh --sqlite /root/rehearsal/hermes.db --apply
```

The second run must create nothing. `subscriptionsWithServer` and
`subscriptionsWithDolphin` stay 0. Proxy and draft rows stay unchanged, and
`sentReminders` stays unchanged.

For the verified 17 December 2026 backup, the expected dry-run counts are 29
linked proxies skipped, 25 active non-proxy rows, 32 archived Hermes-only
proxy records, and 57 imports. A second apply creates 0. Those numbers are
observations about that backup, not rules in the importer.

## Deployment

1. Keep the verified PostgreSQL, SQLite, and configuration backups.
2. Deploy VM Control and run `prisma migrate deploy`. The migration only adds
   `User.privacyMode` and the empty `Subscription` table.
3. Import only after that dry run has been accepted. The command above refuses
   the production database. The production command is explicit:

   ```bash
   # DATABASE_URL is the application's existing database URL. Do not print it.
   sh scripts/stage3-rehearsal.sh \
     --sqlite /var/lib/hermes-relay/hermes.db --dry-run --production
   sh scripts/stage3-rehearsal.sh \
     --sqlite /var/lib/hermes-relay/hermes.db --apply --production
   ```

   Run the apply command again and confirm it creates nothing. SQLite is opened
   read-only. Do not add `--production` while testing an isolated copy.
4. Deploy Hermes. On startup it pulls subscriptions and attaches each imported
   row to the existing local id. Previously sent reminders stay on that id.
5. Confirm one date change from Telegram, one from VM Control, an archive, and
   a restore. Confirm a failed VM Control call does not show a successful
   Telegram confirmation.

## Rollback

1. Start the previous Hermes release. Its SQLite file still has the original
   rows. The new release only adds two link tables.
2. Keep the `Subscription` table. The previous VM Control release ignores it.
   To remove the release completely, restore the PostgreSQL backup taken
   before the migration and point the application at that database.
3. Do not delete the Hermes SQLite file and do not run `prisma migrate reset`.
