#!/bin/sh
# Build a synthetic backup with the reference inventory shape, run the exact
# preview command, then apply the import twice inside the same Docker limits.
set -eu
cd "$(dirname "$0")/.."
. scripts/docker-runtime.sh
apparmor_opt=$(docker_runtime_args)
root=$(pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/vmc-import-test.XXXXXX")
pg="vmc-synth-$$"
apply_pg="vmc-apply-$$"
cleanup() {
  docker rm --force "$pg" "$apply_pg" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT INT TERM

backup="$work/backup"
mkdir -p "$backup" "$work/schema/prisma" "$work/rehearsal"
python3 - "$backup/hermes.db" "$work/seed.sql" <<'PY'
import sqlite3, sys
db_path, sql_path = sys.argv[1], sys.argv[2]
def uid(n):
    return f"00000000-0000-4000-8000-{n:012d}"
db = sqlite3.connect(db_path)
db.execute("""CREATE TABLE expiration_items (
  id integer primary key, item_type text, display_name text, expiration_date text,
  status text, notes text, reminder_mode text, external_source text, external_id text)""")
db.execute("""CREATE TABLE sent_reminders (
  id integer primary key, item_id integer, expiration_date text,
  reminder_kind text, reminder_offset integer, recipient_user_id integer)""")
rows = []
for n in range(1, 18):
    rows.append(("proxy", f"proxy-{n}", "active", "vm-control", uid(n)))
rows.append(("proxy", "draft-proxy", "active", "vm-control", uid(99)))
for n in range(18, 29):
    rows.append(("proxy", f"old-proxy-{n}", "archived", "vm-control", uid(n)))
for n in range(32):
    rows.append(("proxy", f"archived-only-{n}", "archived", None, None))
kinds = [("device", 10), ("domain", 11), ("server", 2), ("subscription", 1), ("other", 1)]
for kind, count in kinds:
    for i in range(count):
        name = "shared-name" if kind == "device" and i < 2 else f"{kind}-{i}"
        rows.append((kind, name, "active", None, None))
assert len(rows) == 86, len(rows)
for i, (kind, name, status, source, external) in enumerate(rows, start=1):
    db.execute("""INSERT INTO expiration_items
      (item_type, display_name, expiration_date, status, reminder_mode, external_source, external_id)
      VALUES (?, ?, '2026-12-20', ?, 'global', ?, ?)""", (kind, name, status, source, external))
for i in range(160):
    db.execute("INSERT INTO sent_reminders (item_id, expiration_date, reminder_kind, reminder_offset, recipient_user_id) VALUES (1,'2026-12-20','daily',?,1)", (i,))
db.commit()
db.close()
lines = ['INSERT INTO "Proxy" (id, ip, provider, "updatedAt") VALUES']
values = [f"('{uid(n)}', '203.0.113.{n}', 'synthetic', CURRENT_TIMESTAMP)" for n in range(1, 33)]
lines.append(",\n".join(values) + ";")
lines.append(f"""INSERT INTO "HermesProxyDraft" (id, "reminderName", "updatedAt")
VALUES ('{uid(99)}', 'synthetic draft', CURRENT_TIMESTAMP);""")
open(sql_path, "w").write("\n".join(lines) + "\n")
print("synthetic rows", len(rows))
PY
cp -a prisma/. "$work/schema/prisma/"
rm -rf "$work/schema/prisma/migrations/20261217120000_subscriptions"

docker run $apparmor_opt -d --name "$pg" --network none --user postgres \
  --entrypoint /bin/sh --tmpfs /tmp:rw,nosuid,nodev,size=256m,mode=1777 \
  -e POSTGRES_PASSWORD=synth postgres:16-alpine -c '
set -eu
data="$(mktemp -d /tmp/pg.XXXXXX)/data"
printf "%s\n" "$POSTGRES_PASSWORD" > /tmp/password
initdb -D "$data" -U bootstrap --encoding=UTF8 --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile=/tmp/password
rm -f /tmp/password
exec postgres -D "$data" -p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories=
' >/dev/null
i=0
until docker exec -e PGPASSWORD=synth "$pg" psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -qAt -c "select 1" 2>/dev/null | grep -q 1
do
  i=$((i + 1))
  [ "$i" -le 40 ] || { echo "synthetic database did not start" >&2; exit 1; }
  sleep 1
done
docker exec -e PGPASSWORD=synth "$pg" psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -q -c "CREATE DATABASE vmcontrol_rehearsal;"
docker run $apparmor_opt --rm --network "container:$pg" --user 1000:1000 \
  -e HOME=/tmp -e CHECKPOINT_DISABLE=1 -e DATABASE_URL='postgresql://bootstrap:synth@127.0.0.1:54329/vmcontrol_rehearsal?connect_timeout=5' \
  -v "$work/schema":/src -v "$root/node_modules":/src/node_modules:ro -w /src node:22-bookworm \
  ./node_modules/.bin/prisma migrate deploy
docker exec -i -e PGPASSWORD=synth "$pg" psql -h 127.0.0.1 -p 54329 -U bootstrap -d vmcontrol_rehearsal -v ON_ERROR_STOP=1 < "$work/seed.sql" >/dev/null
docker exec -e PGPASSWORD=synth "$pg" pg_dump -h 127.0.0.1 -p 54329 -U bootstrap -Fc vmcontrol_rehearsal > "$backup/postgres.dump"
docker rm --force "$pg" >/dev/null
cp "$backup/hermes.db" "$work/rehearsal/hermes.db"

echo "== preview"
preview_start=$(date +%s)
sh scripts/isolated-import-preview.sh "$backup" > "$work/preview.out"
cat "$work/preview.out"
preview_elapsed=$(( $(date +%s) - preview_start ))
node -e '
const fs = require("fs");
const text = fs.readFileSync(process.argv[1], "utf8");
const start = text.indexOf("{");
let depth = 0, end = -1;
for (let i = start; i < text.length; i++) {
  if (text[i] === "{") depth++;
  else if (text[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
}
const report = JSON.parse(text.slice(start, end));
const plan = report.plan;
if (plan.importCount !== 57) process.exit(2);
if (plan.activeNonProxy !== 25) process.exit(3);
if (plan.linkedProxiesSkipped.activeInventory !== 17) process.exit(4);
if (plan.linkedProxiesSkipped.activeDraft !== 1) process.exit(5);
if (plan.linkedProxiesSkipped.archivedInventory !== 11) process.exit(6);
if (plan.hermesOnlyProxyRecords.archived !== 32) process.exit(7);
if (plan.nonProxyImports.active !== 25) process.exit(8);
if (report.subscriptions !== 0) process.exit(9);
if (!report.sqliteUnchanged || !report.proxiesUnchanged || !report.draftsUnchanged) process.exit(10);
console.log("preview_counts_ok");
' "$work/preview.out"
echo "preview_wall_seconds=$preview_elapsed"

run_apply() {
  label=$1
  start=$(date +%s)
  set +e
  out=$(docker run $apparmor_opt --rm --init --network "container:$apply_pg" --user 1000:1000 \
    --cap-drop=ALL --security-opt=no-new-privileges --cpus 1 --memory 1536m --pids-limit 256 \
    --read-only --tmpfs /tmp:rw,nosuid,nodev,size=384m,mode=1777 -e HOME=/tmp -e CHECKPOINT_DISABLE=1 \
    -e NODE_OPTIONS=--experimental-sqlite \
    -e DATABASE_URL='postgresql://bootstrap:synth@127.0.0.1:54329/vmcontrol_rehearsal?connect_timeout=5' \
    -v "$root":/src:ro -v "$root/node_modules":/src/node_modules:ro -v "$work/rehearsal":/rehearsal:ro \
    -w /src node:22-bookworm \
    node scripts/importer/rehearse-subscription-import.mjs --sqlite /rehearsal/hermes.db --apply 2>"$work/$label.err")
  code=$?
  set -e
  elapsed=$(( $(date +%s) - start ))
  printf '%s\n' "$out" > "$work/$label.json"
  echo "${label}_exit=$code"
  echo "${label}_seconds=$elapsed"
  sed -n 's/^importer: /importer: /p' "$work/$label.err"
  if [ "$code" -ne 0 ]; then
    echo "$label failed" >&2
    exit 1
  fi
}

echo "== apply database"
docker run $apparmor_opt -d --name "$apply_pg" --network none --user postgres \
  --entrypoint /bin/sh --tmpfs /tmp:rw,nosuid,nodev,size=256m,mode=1777 \
  -v "$backup":/backup:ro -e POSTGRES_PASSWORD=synth postgres:16-alpine -c '
set -eu
data="$(mktemp -d /tmp/pg.XXXXXX)/data"
printf "%s\n" "$POSTGRES_PASSWORD" > /tmp/password
initdb -D "$data" -U bootstrap --encoding=UTF8 --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile=/tmp/password
rm -f /tmp/password
exec postgres -D "$data" -p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories=
' >/dev/null
i=0
until docker exec -e PGPASSWORD=synth "$apply_pg" psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -qAt -c "select 1" 2>/dev/null | grep -q 1
do
  i=$((i + 1))
  [ "$i" -le 40 ] || exit 1
  sleep 1
done
docker exec -e PGPASSWORD=synth "$apply_pg" psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -q -c "CREATE DATABASE vmcontrol_rehearsal;"
docker exec -e PGPASSWORD=synth "$apply_pg" pg_restore -h 127.0.0.1 -p 54329 -U bootstrap -d vmcontrol_rehearsal --no-owner --no-privileges --exit-on-error /backup/postgres.dump
docker run $apparmor_opt --rm --network "container:$apply_pg" --user 1000:1000 \
  -e HOME=/tmp -e CHECKPOINT_DISABLE=1 -e DATABASE_URL='postgresql://bootstrap:synth@127.0.0.1:54329/vmcontrol_rehearsal?connect_timeout=5' \
  -v "$root":/src:ro -v "$root/node_modules":/src/node_modules:ro -w /src node:22-bookworm \
  ./node_modules/.bin/prisma migrate deploy
run_apply first
run_apply second
node -e '
const fs = require("fs");
const first = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const second = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (first.outcomes.created !== 57 || first.subscriptions !== 57) process.exit(2);
if (second.outcomes.created !== 0 || second.outcomes["already-linked"] !== 57) process.exit(3);
if (second.subscriptions !== 57) process.exit(4);
if (first.subscriptionsWithServer !== 0 || first.subscriptionsWithDolphin !== 0) process.exit(5);
if (!second.proxiesUnchanged || !second.draftsUnchanged || !second.sqliteUnchanged) process.exit(6);
if (second.hermes.sentReminders !== 160 || second.hermes.expirationItems !== 86) process.exit(7);
if (second.inventory.proxies !== 32 || second.inventory.drafts !== 1) process.exit(8);
console.log("apply_counts_ok");
' "$work/first.json" "$work/second.json"
echo "IMPORT_TEST_OK"
