# Centralized subscriptions

VM Control PostgreSQL is the source of truth for subscription records.
Hermes keeps a local SQLite copy so reminders and Telegram commands still
work when VM Control is briefly unreachable. A Hermes change is saved locally
only after VM Control accepts it. A failed call is shown as not saved, and
the same request can be retried.

Inventory proxies are not copied into `Subscription`. Their renewal date
remains on `Proxy`. The dashboard combines those proxy dates with
subscription dates.

## Records

`Subscription` stores the name, category, optional provider, plan, price,
notes, billing cycle, reminder mode, and an optional date. An empty date
stays empty. Status is `ACTIVE`, `PAUSED`, `ARCHIVED`, or `CANCELLED`.
A past date on an active row is shown as expired; the stored status is not
rewritten to a fake expired state.

A subscription may link to one server or one Dolphin account. Those links
are optional and unique. Hermes rows are identified by
`externalSource = hermes` and `hermesItemId`. Repeating an import does not
create a second row. If the stored name, date, or status differs, the import
reports a conflict and leaves the stored row unchanged.

## Synchronization

Hermes uses the existing bearer token.

- `GET /api/integrations/hermes/subscriptions` returns active and paused rows.
- `POST` creates a row with a caller-chosen UUID. The same body returns the
  existing row. A different body for the same UUID is rejected.
- `PATCH /api/integrations/hermes/subscriptions/:id` updates the name, date,
  reminder mode, or status. A supplied `updatedAt` that does not match is
  rejected with HTTP 409, and Hermes does not change its local row.
- `PUT` imports an inventory. It is idempotent and does not delete Hermes data.

Archived and cancelled rows are omitted from the list. After a complete
successful list, Hermes archives local subscription rows that disappeared.
A failed list archives nothing. Proxy rows are archived only by the existing
proxy sync.

## Environment

VM Control reads `HERMES_SYNC_TOKEN`. Hermes reads `VM_CONTROL_URL` and
`VM_CONTROL_TOKEN`, both or neither. The token is never logged or rendered.

## Backup

`scripts/backup-and-verify.sh` dumps a test or scratch database, writes a
checksum, restores into a throwaway database, and compares `AppSettings`
counts. It refuses any other database name. Production rollout steps are in
`docs/production-rollout.md`.
