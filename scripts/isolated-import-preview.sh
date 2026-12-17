#!/bin/sh
# Restore an isolated copy of a backup and dry-run the subscription import.
# The backup directory is read and checksummed. It is not modified.
# Nothing here contacts Telegram or the live application directories.
set -eu
cd "$(dirname "$0")/.."
. scripts/docker-runtime.sh
apparmor_opt=$(docker_runtime_args)
if [ -n "${DOCKER_APPARMOR_PROFILE:-}" ]; then
  echo "apparmor_profile=${DOCKER_APPARMOR_PROFILE}"
else
  echo "apparmor_profile=unset"
fi

if [ "$#" -ne 1 ]; then
  echo "Usage: sh scripts/isolated-import-preview.sh /absolute/backup-directory" >&2
  exit 2
fi

backup=$(readlink -f "$1")
case "$backup" in
  /opt/control|/opt/control/*|/opt/hermes|/opt/hermes/*|/var/lib/hermes-relay|/var/lib/hermes-relay/*)
    echo "Refusing a live application directory" >&2
    exit 2
    ;;
esac
dump="$backup/postgres.dump"
sqlite="$backup/hermes.db"
if [ -L "$dump" ] || [ -L "$sqlite" ] || [ ! -f "$dump" ] || [ ! -f "$sqlite" ]; then
  echo "Refusing a backup that is not two regular files" >&2
  exit 2
fi
live=$(readlink -f /var/lib/hermes-relay/hermes.db 2>/dev/null || true)
if [ "$(readlink -f "$sqlite")" = "$live" ]; then
  echo "Refusing the live Hermes database" >&2
  exit 2
fi

sum() { sha256sum "$1" | awk '{print $1}'; }
dump_before=$(sum "$dump")
sqlite_before=$(sum "$sqlite")
source_commit=$(git rev-parse HEAD 2>/dev/null || echo unknown)

work=$(mktemp -d "${TMPDIR:-/tmp}/vmc-preview.XXXXXX")
pg="vmc-preview-$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
admin=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
reader=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
cleanup() {
  docker rm --force "$pg" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT INT TERM

stage="$work/stage"
modules="$work/modules"
cache="$work/npm"
input="$work/rehearsal"
mkdir -p "$stage/prisma" "$modules" "$cache" "$input"
cp package.json package-lock.json "$stage/"
cp -a prisma/. "$stage/prisma/"
cp -a scripts "$stage/scripts"
mkdir -p "$stage/node_modules"
cp "$dump" "$input/postgres.dump"
cp "$sqlite" "$input/hermes.db"
chmod 444 "$input/hermes.db" "$input/postgres.dump"
if [ "$(id -u)" -eq 0 ]; then
  chown -R 1000:1000 "$work"
fi

redact() { sed -E 's#postgres(ql)?://[^[:space:]]+#postgresql://redacted#g'; }

echo "source_commit=$source_commit"
echo "== install"
# shellcheck disable=SC2086
docker run $apparmor_opt --rm --user 1000:1000 \
  -e HOME=/tmp -e CHECKPOINT_DISABLE=1 -e DATABASE_URL=postgresql://unused@127.0.0.1:1/unused \
  -v "$stage":/src -v "$modules":/src/node_modules -v "$cache":/npm \
  -w /src node:22-bookworm \
  sh -ec 'npm ci --ignore-scripts --no-audit --no-fund --cache /npm && ./node_modules/.bin/prisma generate' \
  >/dev/null

echo "== database"
# shellcheck disable=SC2086
docker run $apparmor_opt -d --name "$pg" --network none --user postgres \
  --entrypoint /bin/sh --tmpfs /tmp:rw,nosuid,nodev,size=256m,mode=1777 \
  -v "$input":/backup:ro \
  -e POSTGRES_PASSWORD="$admin" postgres:16-alpine -c '
set -eu
umask 077
data="$(mktemp -d /tmp/pg.XXXXXX)/data"
printf "%s\n" "$POSTGRES_PASSWORD" > /tmp/password
initdb -D "$data" -U bootstrap --encoding=UTF8 --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile=/tmp/password
rm -f /tmp/password
exec postgres -D "$data" -p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories=
' >/dev/null

i=0
until docker exec -e PGPASSWORD="$admin" "$pg" \
  psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -qAt -c "select 1" 2>/dev/null | grep -q 1
do
  i=$((i + 1))
  if [ "$i" -gt 40 ]; then
    echo "Isolated database did not start" >&2
    exit 1
  fi
  sleep 1
done
docker exec -e PGPASSWORD="$admin" "$pg" \
  psql -h 127.0.0.1 -p 54329 -U bootstrap -d postgres -q -c "CREATE DATABASE vmcontrol_rehearsal;" >/dev/null
docker exec -e PGPASSWORD="$admin" "$pg" \
  pg_restore -h 127.0.0.1 -p 54329 -U bootstrap -d vmcontrol_rehearsal \
  --no-owner --no-privileges --exit-on-error /backup/postgres.dump

echo "== migrate"
if ! docker run $apparmor_opt --rm --network "container:$pg" --user 1000:1000 \
  --cap-drop=ALL --security-opt=no-new-privileges --read-only \
  --tmpfs /tmp:rw,nosuid,nodev,size=384m,mode=1777 -e HOME=/tmp -e CHECKPOINT_DISABLE=1 \
  -e DATABASE_URL="postgresql://bootstrap:${admin}@127.0.0.1:54329/vmcontrol_rehearsal?connect_timeout=5" \
  -v "$stage":/src:ro -v "$modules":/src/node_modules:ro -w /src node:22-bookworm \
  ./node_modules/.bin/prisma migrate deploy >"$work/migrate.out" 2>&1; then
  redact < "$work/migrate.out" >&2
  exit 1
fi
redact < "$work/migrate.out"
docker exec -i -e PGPASSWORD="$admin" "$pg" \
  psql -h 127.0.0.1 -p 54329 -U bootstrap -d vmcontrol_rehearsal -q -v ON_ERROR_STOP=1 <<SQL >/dev/null
CREATE ROLE rehearsal_ro LOGIN PASSWORD '${reader}';
GRANT CONNECT ON DATABASE vmcontrol_rehearsal TO rehearsal_ro;
GRANT USAGE ON SCHEMA public TO rehearsal_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO rehearsal_ro;
ALTER ROLE rehearsal_ro SET default_transaction_read_only = on;
SQL

counts() {
  docker exec -e PGPASSWORD="$admin" "$pg" \
    psql -h 127.0.0.1 -p 54329 -U bootstrap -d vmcontrol_rehearsal -qAt -c \
    'SELECT (SELECT count(*) FROM "Subscription"), (SELECT count(*) FROM "Proxy"), (SELECT count(*) FROM "HermesProxyDraft");'
}
before=$(counts)
echo "== dry_run"
start=$(date +%s)
set +e
dry=$(docker run $apparmor_opt --rm --init --network "container:$pg" --user 1000:1000 \
  --cap-drop=ALL --security-opt=no-new-privileges --cpus 1 --memory 1536m --pids-limit 256 \
  --read-only --tmpfs /tmp:rw,nosuid,nodev,size=384m,mode=1777 -e HOME=/tmp -e CHECKPOINT_DISABLE=1 \
  -e NODE_OPTIONS=--experimental-sqlite \
  -e DATABASE_URL="postgresql://rehearsal_ro:${reader}@127.0.0.1:54329/vmcontrol_rehearsal?connect_timeout=5" \
  -v "$stage":/src:ro -v "$modules":/src/node_modules:ro -v "$input":/rehearsal:ro \
  -w /src node:22-bookworm \
  sh scripts/stage3-rehearsal.sh --sqlite /rehearsal/hermes.db --dry-run 2>"$work/dry.err")
dry_exit=$?
set -e
elapsed=$(( $(date +%s) - start ))
redact < "$work/dry.err" >&2
printf '%s\n' "$dry" | redact
echo "dry_run_exit=$dry_exit"
echo "dry_run_seconds=$elapsed"
after=$(counts)
echo "counts_before=$before"
echo "counts_after=$after"
if [ "$dry_exit" -ne 0 ] || [ "$before" != "$after" ]; then
  echo "Dry run failed or changed the isolated database" >&2
  exit 1
fi
if [ "$(sum "$dump")" != "$dump_before" ] || [ "$(sum "$sqlite")" != "$sqlite_before" ]; then
  echo "Backup files changed" >&2
  exit 1
fi
echo "backup_unchanged=true"
