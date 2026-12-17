# Import rehearsal and deployment

The import reads a copy of Hermes SQLite and writes only the isolated
PostgreSQL database named in `DATABASE_URL`. It skips proxies that already
have a VM Control link, imports every other expiration row, and does not
attach subscriptions to servers or Dolphin accounts.

Do not point it at the production database or `/var/lib/hermes-relay/hermes.db`.
The commands refuse those targets. They do not send Telegram messages.

## Isolated dry run

From a checkout of this pull request, not from `/opt/control` or `/opt/hermes`:

```bash
sh scripts/isolated-import-preview.sh /root/backups/vmcontrol-hermes/20261217T132431Z-t6_t67kg
```

That command is the production-backup dry run. It checksums `postgres.dump`
and `hermes.db`, copies them, restores the copy into a throwaway PostgreSQL
16 container, applies only the pending subscription migration as the database
owner, then runs the import as a role that can only read. The backup directory
and the live application directories are not modified. The container has no
external network. The command does not use `--production`.

The importer is `scripts/importer/rehearse-subscription-import.mjs`. Docker
runs it with plain `node`. It does not run `tsx` or `npx`. A dry run does not
call `prisma migrate deploy`, because the read-only role cannot write the
migration table. The preview script migrates the copy before the dry run.

The JSON report contains counts only. `source_commit` on the line above the
report is the checkout that ran. `implementationCommit` inside the JSON is
`unknown` for this command because the staged copy has no Git directory.
Read the report before applying. The preview command removes its throwaway
database when it finishes. Apply only after the report is accepted, with
`DATABASE_URL` pointed at an isolated database you keep:

```bash
sh scripts/stage3-rehearsal.sh --sqlite /root/rehearsal/hermes.db --apply
sh scripts/stage3-rehearsal.sh --sqlite /root/rehearsal/hermes.db --apply
```

The second run must create nothing. `subscriptionsWithServer` and
`subscriptionsWithDolphin` stay 0. Proxy and draft rows stay unchanged, and
`sentReminders` stays unchanged.

`stage3-rehearsal.sh` is the lower-level command used by the preview script.
Use it directly only when `DATABASE_URL` already points at an isolated
database whose name contains `rehearsal`, and the SQLite file already lives
under a directory named `rehearsal`. Set `NODE_OPTIONS=--experimental-sqlite`.
On a rehearsal database, `--apply` also runs `scripts/rehearse-migrate.sh`.
`--dry-run` does not.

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
