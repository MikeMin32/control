#!/bin/sh
# Dry-run or apply the subscription import against an isolated database.
# Refuses any database URL that is not a rehearsal database.
set -eu
cd "$(dirname "$0")/.."

mode="--dry-run"
sqlite=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --apply) mode="--apply" ;;
    --dry-run) mode="--dry-run" ;;
    --sqlite)
      sqlite="${2:-}"
      shift
      ;;
    *)
      echo "Usage: DATABASE_URL=postgresql://.../vmcontrol_rehearsal $0 --sqlite /absolute/rehearsal/hermes.db [--dry-run|--apply]" >&2
      exit 2
      ;;
  esac
  shift
done

if [ -z "$sqlite" ]; then
  echo "Refusing to run without --sqlite" >&2
  exit 2
fi

npx tsx scripts/assert-rehearsal-database.ts
sh scripts/rehearse-migrate.sh
NODE_OPTIONS="${NODE_OPTIONS:-} --experimental-sqlite" \
  npx tsx scripts/rehearse-subscription-import.ts --sqlite "$sqlite" "$mode"
