#!/usr/bin/env bash
# Executed on the VM by Azure Run Command. Only non-secret release IDs arrive from GitHub.
set -euo pipefail
umask 077
home=${PN_HOME:-/opt/planet-nostalgia}
cd "$home"
exec 9>.lock
flock -w 60 9 || { echo "Another rollout or backup is active." >&2; exit 1; }
export COMPOSE_PROJECT_NAME=planet-nostalgia-stack
export COMPOSE_FILE=compose.yaml:compose.azure.yaml
export COMPOSE_ENV_FILES="$home/.env" SETTINGS_FILE="$home/.env" DEMO_AUTH_FILE="$home/demo.htpasswd"
[[ -s $SETTINGS_FILE && -s $DEMO_AUTH_FILE ]] || { echo "Finish VM setup first." >&2; exit 1; }
registry=ghcr.io/nourmedini1/planet-nostalgia
mkdir -p releases
current=- previous=- highest=0
if [[ -f state ]]; then read -r current previous highest < state; fi
valid_digest() { [[ $1 =~ ^[0-9a-f]{64}$ ]]; }

# A release directory is copied from the exact digest we run. Never git pull on the VM.
stage() {
  local ref=$1 image="$registry@sha256:$1" tmp cid
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
  if [[ ! -d releases/$ref ]]; then
    tmp=$(mktemp -d "$home/releases/.stage.XXXXXX")
    cid=$(docker create --network none "$image")
    if ! docker cp "$cid:/release/." "$tmp/"; then docker rm "$cid"; return 1; fi
    docker rm "$cid"
    mv "$tmp" "releases/$ref"
  fi
}

use_release() {
  cd "$home/releases/$1"
  export PN_IMAGE="$registry@sha256:$1"
}

# Ignore the absolute release directory, but never silently change database images,
# bootstrap scripts, credentials, mounts, or the on-disk compatibility version.
storage_config() (
  use_release "$1"
  docker compose config --no-path-resolution --format json | python3 -c '
import json, sys
c = json.load(sys.stdin)
print(json.dumps([c["volumes"], c["services"]["mongo"], c["services"]["qdrant"]], sort_keys=True))
'
  sha256sum deploy/mongo-init.js deploy/serve-qdrant.sh deploy/init.cjs deploy/storage-version
)

action=${1:-}
case "$action" in
  deploy)
    target=${2:-}; revision=${3:-}; sequence=${4:-}
    valid_digest "$target" && [[ $revision =~ ^[0-9a-f]{40}$ && $sequence =~ ^[1-9][0-9]{0,12}$ ]] || exit 2
    if (( sequence < highest )); then echo 'Superseded release refused.' >&2; exit 1; fi
    stage "$target"
    [[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$registry@sha256:$target") = "$revision" ]]
    ;;
  rollback)
    target=$previous; sequence=$highest
    valid_digest "$target" || { echo 'No previous healthy release.' >&2; exit 1; }
    stage "$target"
    ;;
  *) exit 2 ;;
esac
(use_release "$target"; docker compose config -q)
if [[ $current != - ]]; then
  valid_digest "$current"
  stage "$current"
  old=$(storage_config "$current")
  new=$(storage_config "$target")
  [[ $old = "$new" ]] || { echo "Database change requires a reviewed maintenance window and a verified backup." >&2; exit 1; }
  # Missing persistent storage must never silently become an empty installation.
  for volume in mongo_data mongo_config qdrant_data uploads mongo_auth qdrant_auth app_auth certificates primary_keys catalog_keys; do
    docker volume inspect "${COMPOSE_PROJECT_NAME}_$volume" >/dev/null
  done
fi

apply_release() (
  set -e
  use_release "$1"
  # Setup reuses generated passwords and refreshes only the allowlisted provider files.
  docker compose run -T --interactive=false --rm --no-deps setup
  # Keep the existing database containers even when the new release uses a different bind path.
  docker compose up -d --no-build --no-deps --no-recreate --wait --wait-timeout 120 mongo qdrant
  # A manual redeploy also reloads rotated provider keys, even with an unchanged image.
  docker compose up -d --no-build --no-deps --force-recreate --wait --wait-timeout 120 web app
  docker compose up -d --no-build --no-deps --wait --wait-timeout 240 nginx
  sh scripts/compose-check.sh
  # The importer resumes incomplete work in the background. It never resets an existing library.
  docker compose up -d --no-build --no-deps catalog
)

# A subshell with errexit ensures even a failure halfway through Compose triggers recovery.
set +e
apply_release "$target"
result=$?
set -e
if (( result != 0 )); then
  if [[ $current != - && $target != "$current" ]]; then
    echo "Health check failed. Restoring previous release." >&2
    apply_release "$current"
  fi
  exit 1
fi
if [[ $target != "$current" ]]; then previous=$current; fi
printf '%s %s %s\n' "$target" "$previous" "$sequence" > state.next
mv state.next state
echo "Healthy release $target"
