#!/bin/sh
# Check AppArmor argument generation without starting Docker or loading a profile.
set -eu
cd "$(dirname "$0")/.."
. scripts/docker-runtime.sh

unset DOCKER_APPARMOR_PROFILE
result=$(docker_runtime_args || true)
if [ -n "$result" ]; then
  echo "An unset profile must not add Docker arguments" >&2
  exit 1
fi

err=$(mktemp)
profiles=$(mktemp)
trap 'rm -f "$profiles" "$err"' EXIT
for refused in unconfined privileged 'control docker' '../control-docker' 'apparmor=unconfined'; do
  if DOCKER_APPARMOR_PROFILE=$refused docker_runtime_args >/dev/null 2>"$err"; then
    echo "Profile was accepted: $refused" >&2
    exit 1
  fi
done

printf '%s\n' 'docker-default (enforce)' > "$profiles"
if APPARMOR_PROFILES_FILE=$profiles DOCKER_APPARMOR_PROFILE=control-docker docker_runtime_args >/dev/null 2>"$err"; then
  echo "A missing profile was accepted" >&2
  exit 1
fi
if ! grep -q 'not loaded' "$err"; then
  echo "Missing profile did not report that it is not loaded" >&2
  exit 1
fi

printf '%s\n' 'control-docker (enforce)' >> "$profiles"
got=$(APPARMOR_PROFILES_FILE=$profiles DOCKER_APPARMOR_PROFILE=control-docker docker_runtime_args)
expected='--security-opt
apparmor=control-docker'
if [ "$got" != "$expected" ]; then
  echo "Loaded profile produced unexpected arguments" >&2
  printf '%s\n' "$got" >&2
  exit 1
fi

if grep -n 'docker exec' scripts/isolated-import-preview.sh | grep -q security-opt; then
  echo "docker exec must not receive a security option" >&2
  exit 1
fi
if ! grep -q 'docker_runtime_args' scripts/isolated-import-preview.sh; then
  echo "Preview script does not apply the runtime arguments" >&2
  exit 1
fi
if ! grep -q 'CHECKPOINT_DISABLE=1' scripts/isolated-import-preview.sh; then
  echo "Preview script does not set CHECKPOINT_DISABLE" >&2
  exit 1
fi

echo "apparmor_args_ok"
