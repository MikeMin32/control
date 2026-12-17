#!/bin/bash
# Isolated Stage 3 rehearsal. Run this only on the production host, as root,
# after reading docs/stage3-rehearsal.md. It does not change /opt, production
# containers, or the verified backup.
set -euo pipefail

BACKUP=/root/backups/vmcontrol-hermes/20261217T132431Z-t6_t67kg
ROOT=/root/rehearsal
export GIT_TERMINAL_PROMPT=0

usage() {
  echo "Usage: CONTROL_COMMIT=... HERMES_COMMIT=... $0 {checkout|install|restore|migrate-sqlite|migrate-postgres|dry-run|apply|cleanup}" >&2
  exit 2
}

assert_safe_target() {
  case "$1" in
    /root/rehearsal|/root/rehearsal/*) ;;
    *)
      echo "Refusing a path outside /root/rehearsal" >&2
      exit 1
      ;;
  esac
  case "$1" in
    /root/backups|/root/backups/*|/opt/control|/opt/control/*|/opt/hermes|/opt/hermes/*)
      echo "Refusing a protected path" >&2
      exit 1
      ;;
  esac
}

require_commits() {
  if [ -z "${CONTROL_COMMIT:-}" ] || [ -z "${HERMES_COMMIT:-}" ]; then
    echo "Set CONTROL_COMMIT and HERMES_COMMIT to the reviewed pull-request commits" >&2
    exit 2
  fi
  case "$CONTROL_COMMIT$HERMES_COMMIT" in
    *[!0-9a-f]*)
      echo "Refusing a commit value that is not a hex hash" >&2
      exit 2
      ;;
  esac
}

require_sources() {
  require_commits
  test "$(git -C "$ROOT/src/control" rev-parse HEAD)" = "$CONTROL_COMMIT"
  test "$(git -C "$ROOT/src/hermes" rev-parse HEAD)" = "$HERMES_COMMIT"
  git -C "$ROOT/src/control" cat-file -e "$CONTROL_COMMIT:scripts/rehearse-subscription-import.ts"
  git -C "$ROOT/src/control" cat-file -e "$CONTROL_COMMIT:prisma/migrations/20261217120000_subscriptions/migration.sql"
  git -C "$ROOT/src/hermes" cat-file -e "$HERMES_COMMIT:scripts/rehearse_sqlite_migrate.py"
}

clone_commit() {
  local source_repo="$1"
  local dest="$2"
  local branch="$3"
  local commit="$4"
  assert_safe_target "$dest"
  if [ -d "$dest/.git" ]; then
    test "$(git -C "$dest" rev-parse HEAD)" = "$commit"
    return
  fi
  local origin
  origin="$(git -C "$source_repo" remote get-url origin)"
  case "$origin" in
    *://*:*@*)
      echo "Refusing a remote URL that contains credentials" >&2
      exit 1
      ;;
  esac
  git init "$dest"
  git -C "$dest" remote add origin "$origin"
  git -C "$dest" fetch origin "$branch"
  git -C "$dest" checkout --detach "$commit"
  test "$(git -C "$dest" rev-parse HEAD)" = "$commit"
}

checkout_sources() {
  require_commits
  git -C /opt/control rev-parse --is-inside-work-tree >/dev/null
  git -C /opt/hermes rev-parse --is-inside-work-tree >/dev/null
  install -d -m 700 "$ROOT" "$ROOT/src"
  clone_commit /opt/control "$ROOT/src/control" cursor/central-subscriptions-b3b7 "$CONTROL_COMMIT"
  clone_commit /opt/hermes "$ROOT/src/hermes" cursor/central-subscriptions-b3b7 "$HERMES_COMMIT"
  require_sources
  echo "checked out control $CONTROL_COMMIT"
  echo "checked out hermes $HERMES_COMMIT"
}

verify_backup() {
  test -d "$BACKUP"
  test -f "$BACKUP/postgres.dump"
  test -f "$BACKUP/hermes.db"
  test -f "$BACKUP/SHA256SUMS"
  (
    cd "$BACKUP"
    grep -E ' (postgres\.dump|hermes\.db)$' SHA256SUMS | sha256sum -c -
  )
}

psql_sql() {
  local database="$1"
  local sql="$2"
  docker cp "$ROOT/pgpass" rehearsal-pg:/tmp/pgpass
  docker exec -u postgres rehearsal-pg chmod 600 /tmp/pgpass
  set +e
  printf '%s\n' "$sql" | docker exec -i -u postgres rehearsal-pg \
    sh -c "PGPASSWORD=\$(cat /tmp/pgpass) psql -h 127.0.0.1 -U rehearsal -d \"$database\" -v ON_ERROR_STOP=1 -At -f -"
  local status=$?
  set -e
  docker exec -u postgres rehearsal-pg rm -f /tmp/pgpass
  return "$status"
}

count_postgres() {
  local subscription_sql="$1"
  psql_sql vmcontrol_rehearsal "
SELECT 'tables', COUNT(*)::text
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
UNION ALL
SELECT 'migrations', COUNT(*)::text FROM \"_prisma_migrations\"
UNION ALL
SELECT 'proxies', COUNT(*)::text FROM \"Proxy\"
UNION ALL
SELECT 'drafts', COUNT(*)::text FROM \"HermesProxyDraft\"
UNION ALL
SELECT 'servers', COUNT(*)::text FROM \"Server\"
UNION ALL
SELECT 'dolphins', COUNT(*)::text FROM \"DolphinAccount\"
UNION ALL
SELECT 'dolphins_retired', COUNT(*)::text FROM \"DolphinAccount\" WHERE \"retiredAt\" IS NOT NULL
UNION ALL
SELECT 'machines', COUNT(*)::text FROM \"Machine\"
UNION ALL
SELECT 'machines_active', COUNT(*)::text FROM \"Machine\" WHERE \"archivedAt\" IS NULL
UNION ALL
$subscription_sql
"
}

expect_counts() {
  local subscription_sql="$1"
  local expected="$2"
  local actual
  actual="$(count_postgres "$subscription_sql" | sort)"
  echo "$actual"
  if [ "$actual" != "$(printf '%s\n' "$expected" | sort)" ]; then
    echo "Isolated database counts do not match the expected rehearsal state" >&2
    exit 1
  fi
}

check_report() {
  python3 - "$1" "$2" <<'PY'
import json
import sys

path, kind = sys.argv[1], sys.argv[2]
text = open(path, encoding="utf-8").read()
for needle in ('"displayName"', '"accountName"', '"notes"', '"ip"', '"wallet"', "postgresql://"):
    if needle in text:
        sys.exit("Refusing a report that contains record fields")
report = json.loads(text)
common = {
    ("hermes", "expirationItems"): 86,
    ("hermes", "sentReminders"): 160,
    ("inventory", "proxies"): 32,
    ("inventory", "drafts"): 1,
    ("inventory", "servers"): 2,
    ("inventory", "dolphinAccounts"): 13,
    ("inventory", "dolphinRetired"): 1,
    ("plan", "activeNonProxy"): 25,
    ("plan", "linkedProxiesSkipped", "activeInventory"): 17,
    ("plan", "linkedProxiesSkipped", "activeDraft"): 1,
    ("plan", "linkedProxiesSkipped", "archivedInventory"): 11,
    ("plan", "linkedProxiesSkipped", "other"): 0,
    ("plan", "linkedProxiesSkipped", "missingTarget"): 0,
    ("plan", "hermesOnlyProxyRecords", "active"): 0,
    ("plan", "hermesOnlyProxyRecords", "paused"): 0,
    ("plan", "hermesOnlyProxyRecords", "archived"): 32,
    ("plan", "nonProxyImports", "active"): 25,
    ("plan", "nonProxyImports", "paused"): 0,
    ("plan", "nonProxyImports", "archived"): 0,
    ("plan", "importsByCategory", "SERVER"): 2,
    ("plan", "importsByCategory", "DOLPHIN"): 0,
    ("plan", "importsByCategory", "DEVICE"): 10,
    ("plan", "importsByCategory", "DOMAIN"): 11,
    ("plan", "importsByCategory", "GENERIC"): 1,
    ("plan", "importsByCategory", "OTHER"): 1,
    ("plan", "importsByCategory", "PROXY_RECORD"): 32,
    ("plan", "importCount"): 57,
    ("plan", "invalid", "blankName"): 0,
    ("plan", "invalid", "unknownType"): 0,
    ("plan", "invalid", "badDate"): 0,
    ("plan", "invalid", "badStatus"): 0,
    ("plan", "duplicateHermesIds"): 0,
    ("plan", "duplicateNameGroupsWithMultipleActive"): 0,
    ("plan", "serverAssociations", "vmControlServers"): 2,
    ("plan", "serverAssociations", "hermesServerRows"): 2,
    ("plan", "serverAssociations", "linksWritten"): 0,
    ("plan", "dolphinNameMatches", "linksWritten"): 0,
    ("subscriptionsWithServer",): 0,
    ("subscriptionsWithDolphin",): 0,
    ("activityEventsDelta",): 0,
    ("proxiesUnchanged",): True,
    ("draftsUnchanged",): True,
    ("sqliteUnchanged",): True,
    ("failures",): {},
}
if kind == "dry-run":
    common[("mode",)] = "dry-run"
    common[("outcomes",)] = None
    common[("subscriptions",)] = 0
    common[("plan", "blockers")] = []
elif kind == "first":
    common[("mode",)] = "apply"
    common[("outcomes", "created")] = 57
    common[("outcomes", "already-linked")] = 0
    common[("outcomes", "conflict")] = 0
    common[("outcomes", "invalid")] = 0
    common[("subscriptions",)] = 57
elif kind == "second":
    common[("mode",)] = "apply"
    common[("outcomes", "created")] = 0
    common[("outcomes", "already-linked")] = 57
    common[("outcomes", "conflict")] = 0
    common[("outcomes", "invalid")] = 0
    common[("subscriptions",)] = 57
else:
    sys.exit("Unknown report kind")

def lookup(obj, parts):
    for part in parts:
        obj = obj[part]
    return obj

bad = []
for parts, expected in common.items():
    try:
        actual = lookup(report, parts)
    except (KeyError, TypeError):
        bad.append(".".join(parts) + " missing")
        continue
    if actual != expected:
        bad.append(".".join(parts) + f" expected {expected} got {actual}")
if bad:
    print("\n".join(bad))
    sys.exit(1)
print(f"{kind} report matches the production inventory")
PY
}

run_import() {
  local mode="$1"
  local dest="$2"
  docker run --rm --network rehearsal-net --name rehearsal-import \
    --env-file "$ROOT/import.env" \
    -e NODE_OPTIONS=--experimental-sqlite \
    -v "$ROOT/src/control:/src" \
    -v "$ROOT/hermes.db:/rehearsal/hermes.db:ro" \
    -w /src \
    node:22-bookworm-slim \
    npx --no-install tsx scripts/rehearse-subscription-import.ts \
      --sqlite /rehearsal/hermes.db "$mode" \
    >"$dest"
  chmod 600 "$dest"
}

command_name="${1:-}"
case "$command_name" in
  checkout)
    checkout_sources
    ;;
  install)
    require_sources
    docker run --rm --network none --user postgres --entrypoint id postgres:16-alpine -u >/dev/null
    docker run --rm --name rehearsal-npm \
      -v "$ROOT/src/control:/src" \
      -w /src \
      node:22-bookworm-slim \
      npm ci
    install -d -m 700 "$ROOT/pydeps"
    docker run --rm --name rehearsal-pydeps \
      -v "$ROOT/pydeps:/deps" \
      python:3.12-slim \
      pip install --no-cache-dir --target /deps 'aiosqlite>=0.20,<1'
    ;;
  restore)
    require_sources
    verify_backup
    assert_safe_target "$ROOT/pgdata"
    if docker inspect rehearsal-pg >/dev/null 2>&1; then
      echo "rehearsal-pg already exists; refusing to replace it" >&2
      exit 1
    fi
    if docker network inspect rehearsal-net >/dev/null 2>&1; then
      test "$(docker network inspect -f '{{.Internal}}' rehearsal-net)" = "true"
    else
      docker network create --internal rehearsal-net
    fi
    python3 - <<'PY'
import pathlib
import secrets
root = pathlib.Path("/root/rehearsal")
password = secrets.token_hex(24)
(root / "pgpass").write_text(password + "\n")
(root / "pgpass").chmod(0o600)
(root / "import.env").write_text(
    "DATABASE_URL=postgresql://rehearsal:"
    + password
    + "@rehearsal-pg:5432/vmcontrol_rehearsal\nNODE_ENV=production\n"
)
(root / "import.env").chmod(0o600)
PY
    pg_uid="$(docker run --rm --network none --user postgres --entrypoint id postgres:16-alpine -u)"
    install -d -o "$pg_uid" -g "$pg_uid" -m 700 "$ROOT/pgdata"
    docker run --rm --network none --user postgres \
      -v "$ROOT/pgdata:/var/lib/postgresql/data" \
      -v "$ROOT/pgpass:/pgpass:ro" \
      --entrypoint initdb \
      postgres:16-alpine \
      --username=rehearsal \
      --pwfile=/pgpass \
      --auth=scram-sha-256 \
      --pgdata=/var/lib/postgresql/data
    docker run -d --name rehearsal-pg \
      --network rehearsal-net \
      --network-alias rehearsal-pg \
      --user postgres \
      -v "$ROOT/pgdata:/var/lib/postgresql/data" \
      --entrypoint postgres \
      postgres:16-alpine \
      -c listen_addresses='*' \
      -c unix_socket_directories='' \
      -c log_statement=none \
      -c log_min_error_statement=panic \
      -c log_connections=off
    python3 - <<'PY'
import json
import subprocess
import time

def inspect(fmt):
    return subprocess.check_output(["docker", "inspect", "-f", fmt, "rehearsal-pg"], text=True)

for _ in range(20):
    if subprocess.call(
        ["docker", "exec", "-u", "postgres", "rehearsal-pg", "pg_isready", "-h", "127.0.0.1", "-U", "rehearsal"],
        stdout=subprocess.DEVNULL,
    ) == 0:
        break
    time.sleep(1)
else:
    raise SystemExit("Isolated PostgreSQL did not become ready")
networks = json.loads(inspect("{{json .NetworkSettings.Networks}}"))
if list(networks) != ["rehearsal-net"]:
    raise SystemExit("Isolated PostgreSQL is attached to an unexpected network")
ports = inspect("{{json .HostConfig.PortBindings}}").strip()
if ports not in {"null", "{}"}:
    raise SystemExit("Isolated PostgreSQL published a port")
PY
    psql_sql postgres "CREATE DATABASE vmcontrol_rehearsal"
    docker cp "$BACKUP/postgres.dump" rehearsal-pg:/tmp/postgres.dump
    docker cp "$ROOT/pgpass" rehearsal-pg:/tmp/pgpass
    docker exec -u postgres rehearsal-pg chmod 600 /tmp/pgpass
    set +e
    docker exec -u postgres rehearsal-pg \
      sh -c 'PGPASSWORD=$(cat /tmp/pgpass) pg_restore -h 127.0.0.1 -U rehearsal -d vmcontrol_rehearsal --no-owner --no-privileges /tmp/postgres.dump' \
      >"$ROOT/pg_restore.log" 2>&1
    restore_status=$?
    set -e
    chmod 600 "$ROOT/pg_restore.log"
    docker exec -u postgres rehearsal-pg rm -f /tmp/pgpass /tmp/postgres.dump
    if [ "$restore_status" -gt 1 ]; then
      echo "pg_restore failed; the log stays in /root/rehearsal and must not be pasted" >&2
      exit 1
    fi
    expect_counts "SELECT 'subscriptions', CASE WHEN to_regclass('public.\"Subscription\"') IS NULL THEN 'absent' ELSE 'present' END" "$(cat <<'EOF'
dolphins|13
dolphins_retired|1
drafts|1
machines|28
machines_active|18
migrations|10
proxies|32
servers|2
subscriptions|absent
tables|21
EOF
)"
    install -d -m 700 "$ROOT"
    cp -a "$BACKUP/hermes.db" "$ROOT/hermes.db"
    chmod 600 "$ROOT/hermes.db"
    ;;
  migrate-sqlite)
    require_sources
    test -f "$ROOT/hermes.db"
    docker run --rm --network none --name rehearsal-sqlite \
      -v "$ROOT/src/hermes:/src:ro" \
      -v "$ROOT/pydeps:/deps:ro" \
      -v "$ROOT/hermes.db:/rehearsal/hermes.db" \
      -e PYTHONPATH=/deps \
      -w /src \
      python:3.12-slim \
      python scripts/rehearse_sqlite_migrate.py /rehearsal/hermes.db \
      | tee "$ROOT/sqlite-migration.json"
    chmod 600 "$ROOT/sqlite-migration.json"
    python3 - <<'PY'
import json
report = json.load(open("/root/rehearsal/sqlite-migration.json", encoding="utf-8"))
expected = {
    "schema_version_before": 3,
    "schema_version_after": 4,
    "expiration_items": 86,
    "sent_reminders": 160,
    "rows_unchanged": True,
    "vm_control_links": 0,
    "subscription_create_intents": 0,
}
if report != expected:
    raise SystemExit("SQLite rehearsal migration did not match the expected counts")
print("sqlite migration matches the production inventory")
PY
    ;;
  migrate-postgres)
    require_sources
    test -f "$ROOT/import.env"
    docker run --rm --network rehearsal-net --name rehearsal-migrate \
      --env-file "$ROOT/import.env" \
      -v "$ROOT/src/control:/src" \
      -w /src \
      node:22-bookworm-slim \
      sh scripts/rehearse-migrate.sh
    expect_counts "SELECT 'subscriptions', COUNT(*)::text FROM \"Subscription\"" "$(cat <<'EOF'
dolphins|13
dolphins_retired|1
drafts|1
machines|28
machines_active|18
migrations|11
proxies|32
servers|2
subscriptions|0
tables|22
EOF
)"
    ;;
  dry-run)
    require_sources
    run_import --dry-run "$ROOT/report-dry-run.json"
    check_report "$ROOT/report-dry-run.json" dry-run
    cat "$ROOT/report-dry-run.json"
    ;;
  apply)
    require_sources
    phase="${2:-}"
    check_report "$ROOT/report-dry-run.json" dry-run
    if [ "$phase" = "first" ]; then
      test ! -f "$ROOT/apply-1.ok"
      run_import --apply "$ROOT/report-apply-1.json"
      check_report "$ROOT/report-apply-1.json" first
      cat "$ROOT/report-apply-1.json"
      touch "$ROOT/apply-1.ok"
    elif [ "$phase" = "second" ]; then
      test -f "$ROOT/apply-1.ok"
      test ! -f "$ROOT/apply-2.ok"
      run_import --apply "$ROOT/report-apply-2.json"
      check_report "$ROOT/report-apply-2.json" second
      cat "$ROOT/report-apply-2.json"
      touch "$ROOT/apply-2.ok"
    else
      usage
    fi
    ;;
  cleanup)
    assert_safe_target "$ROOT"
    if docker inspect rehearsal-pg >/dev/null 2>&1; then
      test "$(docker inspect -f '{{.Name}}' rehearsal-pg)" = "/rehearsal-pg"
      docker rm -f rehearsal-pg
    fi
    for name in rehearsal-npm rehearsal-pydeps rehearsal-sqlite rehearsal-migrate rehearsal-import; do
      if docker inspect "$name" >/dev/null 2>&1; then
        test "$(docker inspect -f '{{.Name}}' "$name")" = "/$name"
        docker rm -f "$name"
      fi
    done
    if docker network inspect rehearsal-net >/dev/null 2>&1; then
      test "$(docker network inspect -f '{{.Name}}' rehearsal-net)" = "rehearsal-net"
      docker network rm rehearsal-net
    fi
    rm -rf "$ROOT"
    test -d "$BACKUP"
    echo "removed rehearsal containers, network, and /root/rehearsal"
    echo "verified backup remains at $BACKUP"
    ;;
  *)
    usage
    ;;
esac
