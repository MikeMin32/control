#!/bin/sh
# Dry-run or apply the subscription import against an isolated database.
# Refuses any database URL that is not a rehearsal database.
set -eu
cd "$(dirname "$0")/.."

mode="--dry-run"
sqlite=""
production=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --apply) mode="--apply" ;;
    --dry-run) mode="--dry-run" ;;
    --production) production="--production" ;;
    --sqlite)
      sqlite="${2:-}"
      shift
      ;;
    *)
      echo "Usage: DATABASE_URL=postgresql://.../vmcontrol_rehearsal $0 --sqlite /absolute/rehearsal/hermes.db [--dry-run|--apply]" >&2
      echo "Production import, only after the isolated dry run: add --production. The default refuses a production database." >&2
      exit 2
      ;;
  esac
  shift
done

if [ -z "$sqlite" ]; then
  echo "Refusing to run without --sqlite" >&2
  exit 2
fi

if [ -z "$production" ]; then
  node scripts/importer/assert-rehearsal-database.mjs
fi
# A dry run must work for a role that can only read. Migration is a separate
# writable step: scripts/rehearse-migrate.sh, or --apply below.
if [ "$mode" = "--apply" ] && [ -z "$production" ]; then
  sh scripts/rehearse-migrate.sh
fi
NODE_OPTIONS="${NODE_OPTIONS:-} --experimental-sqlite" \
  node scripts/importer/rehearse-subscription-import.mjs --sqlite "$sqlite" "$mode" $production
