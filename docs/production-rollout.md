# Production rollout

This procedure is prepared and has not been run against production. Do not
start it until the current backups and the dry-run report have been reviewed.

The development machine used for this change does not contain `/opt/control`
or `/opt/hermes`. Apply the pull-request commits on the hosts that run the
applications. Do not push to `main` as part of this change.

## Before changing data

1. Confirm both applications are healthy and note their Git commits and
   container image identifiers.
2. Dump PostgreSQL with `pg_dump --format=custom` to a directory outside the
   web root, mode `0700`, file mode `0600`. Record the SHA-256 checksum.
3. Restore that dump into a new empty database and compare subscription,
   proxy, server, and Dolphin counts with the source. Drop the scratch
   database after the comparison.
4. Back up Hermes SQLite with the SQLite backup API, not a file copy during
   writes. Run `PRAGMA integrity_check` and restore the copy into a temporary
   file. Compare `expiration_items` counts.
5. Export the Hermes inventory with the read-only inventory function and
   review every row. Linked VM Control proxies must be `already-linked`.
   Unknown dates must stay null. Conflicts must be reviewed before import.

## Cutover

1. Deploy the VM Control migration first. It only adds `User.privacyMode`
   and `Subscription`.
2. Pause new Telegram subscription writes or tell operators that a failed
   call means the change was not saved.
3. Import the reviewed inventory. Run it again and confirm it creates nothing
   new and reports conflicts instead of overwriting newer rows.
4. Deploy the Hermes build that pulls subscriptions and proxies on the same
   reminder schedule. Hermes attaches an imported row to the existing local
   id when `hermesItemId` matches, so previously sent reminders stay attached.
5. Confirm a date change from each side, an archive, and a restore. Confirm a
   failed VM Control call does not show a successful Telegram confirmation.
6. Confirm the dashboard counts match the database and that retired proxies
   are not shown as available.

## Rollback

1. Stop the new Hermes process and start the previous release. Its database
   still contains the original rows.
2. Keep the new `Subscription` table. The old VM Control release ignores it.
   If the release must be removed, restore the PostgreSQL dump taken before
   the migration into a replacement database and point the application back
   at it. Do not run `prisma migrate reset`.
3. Do not delete the Hermes SQLite file. The original rows are still present.
