#!/bin/sh
# Apply the pending Prisma migration only when DATABASE_URL names the rehearsal database.
set -eu
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ]; then
  echo "Refusing to migrate without DATABASE_URL" >&2
  exit 2
fi
node scripts/importer/assert-rehearsal-database.mjs
export CHECKPOINT_DISABLE=1
./node_modules/.bin/prisma migrate deploy
