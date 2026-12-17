#!/bin/sh
# Show whether this host can create a Unix stream socket in Docker.
# A named DOCKER_APPARMOR_PROFILE must be loaded. This script does not load
# profiles, change AppArmor, or restart Docker.
set -eu
cd "$(dirname "$0")/.."
. scripts/docker-runtime.sh

python3 -c 'import socket; a,b=socket.socketpair(); a.close(); b.close(); print("host_unix_socket=ok")'

socket_js='const net=require("net"); const s=net.createServer(); s.listen("/tmp/vmc-apparmor.sock",()=>{console.log("container_unix_socket=ok"); s.close();});'

echo "== docker_default"
set +e
docker run --rm --network none node:22-bookworm node -e "$socket_js"
default_exit=$?
set -e
if [ "$default_exit" -eq 0 ]; then
  echo "default_profile_socket=ok"
else
  echo "default_profile_socket=denied"
fi

if [ -z "${DOCKER_APPARMOR_PROFILE:-}" ]; then
  echo "apparmor_profile=unset"
  echo "Named profile test skipped."
  exit 0
fi

docker_runtime_args >/dev/null
echo "== named_profile"
# The profile check above exits before Docker when the profile is not loaded.
# shellcheck disable=SC2046
docker run --rm --network none $(docker_runtime_args) node:22-bookworm node -e "$socket_js"
echo "named_profile_socket=ok"
