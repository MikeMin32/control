#!/bin/sh
# Optional host AppArmor profile for docker run and docker create.
# Leave DOCKER_APPARMOR_PROFILE unset where the profile is not loaded.
# Do not pass the result to docker exec. docker exec cannot set a profile.

docker_runtime_args() {
  profile=${DOCKER_APPARMOR_PROFILE:-}
  if [ -z "$profile" ]; then
    return 0
  fi
  case "$profile" in
    unconfined|privileged)
      echo "Refusing AppArmor profile ${profile}." >&2
      return 2
      ;;
  esac
  case "$profile" in
    *[!A-Za-z0-9_-]*)
      echo "Refusing AppArmor profile name." >&2
      return 2
      ;;
  esac
  profiles=${APPARMOR_PROFILES_FILE:-/sys/kernel/security/apparmor/profiles}
  if [ ! -r "$profiles" ] || ! grep -Eq "^${profile} \\((enforce|complain)\\)\$" "$profiles" 2>/dev/null; then
    echo "AppArmor profile ${profile} is not loaded. Load it on the host before starting containers." >&2
    return 2
  fi
  printf '%s\n' --security-opt "apparmor=${profile}"
}
