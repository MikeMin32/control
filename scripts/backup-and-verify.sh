#!/usr/bin/env bash
# Dump a non-production VM Control database, checksum it, and restore it
# into a throwaway database. Refuses a database whose name is not a test
# or scratch database. Does not print the connection string.
set -euo pipefail

url="${DATABASE_URL:?DATABASE_URL is required}"
name="${url##*/}"
name="${name%%\?*}"
case "$name" in
  *test*|*scratch*) ;;
  *)
    echo "Refusing to dump a database whose name is not a test or scratch database." >&2
    exit 2
    ;;
esac
if ! command -v pg_dump >/dev/null 2>&1 || ! command -v pg_restore >/dev/null 2>&1 || ! command -v psql >/dev/null 2>&1; then
  echo "PostgreSQL client tools are required." >&2
  exit 3
fi

dest="${BACKUP_DIR:-/tmp/vmcontrol-backups}"
mkdir -p "$dest"
chmod 700 "$dest"
stamp="$(date +%Y%m%d%H%M%S)"
file="$dest/${name}-${stamp}.dump"
admin="${url%/*}/postgres"
scratch="${name}_scratch_${stamp}"
scratch_url="${url%/*}/${scratch}"

pg_dump --format=custom --file="$file" "$url"
chmod 600 "$file"
checksum="$(sha256sum "$file" | awk '{print $1}')"
psql "$admin" --set=ON_ERROR_STOP=1 --command="CREATE DATABASE \"${scratch}\"" >/dev/null
pg_restore --dbname="$scratch_url" --no-owner --no-privileges "$file" >/dev/null
source_settings="$(psql "$url" --tuples-only --no-align --command='SELECT COUNT(*) FROM "AppSettings"')"
restored_settings="$(psql "$scratch_url" --tuples-only --no-align --command='SELECT COUNT(*) FROM "AppSettings"')"
count_sql=$(cat <<'SQL'
SELECT
  (SELECT COUNT(*) FROM "Server") || ',' ||
  (SELECT COUNT(*) FROM "Machine") || ',' ||
  (SELECT COUNT(*) FROM "Proxy") || ',' ||
  (SELECT COUNT(*) FROM "DolphinAccount") || ',' ||
  (SELECT COUNT(*) FROM "Subscription") || ',' ||
  (SELECT COUNT(*) FROM "Machine" m JOIN "Server" s ON s.id = m."serverId")
SQL
)
source_counts="$(psql "$url" --tuples-only --no-align --command="$count_sql")"
restored_counts="$(psql "$scratch_url" --tuples-only --no-align --command="$count_sql")"
psql "$admin" --command="DROP DATABASE IF EXISTS \"${scratch}\"" >/dev/null

if [[ "$source_settings" != "$restored_settings" || "$source_counts" != "$restored_counts" ]]; then
  echo "Restore verification failed." >&2
  exit 4
fi

printf 'backup=%s\nchecksum=%s\nsettings=%s\nserver_machine_proxy_dolphin_subscription_linked=%s\nverified=restored\n' \
  "$file" "$checksum" "$source_settings" "$source_counts"
