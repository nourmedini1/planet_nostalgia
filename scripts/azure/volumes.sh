#!/usr/bin/env bash
# Installed by setup-vm.sh. Standard output is reserved for the backup stream.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
exec 9>.lock
flock -w 30 9 || { echo "A release or backup is in progress." >&2; exit 1; }
project=planet-nostalgia-stack
image=node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
# Include both database credentials. Setup derives app credentials again on restore.
# Provider keys, TLS private keys and the shared login stay on the original host.
volumes=(mongo_data mongo_config mongo_auth qdrant_data qdrant_auth uploads)
mounts=()
helper=(docker run --rm --network none --read-only --cap-drop ALL --cap-add DAC_OVERRIDE
        --security-opt no-new-privileges:true --workdir /snapshot --entrypoint tar)
docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image" >&2
case "${1:-}" in
  backup)
    [[ -s state ]] || { echo "No verified deployment." >&2; exit 1; }
    for name in "${volumes[@]}"; do
      vol=${project}_$name
      docker volume inspect "$vol" >/dev/null
      mounts+=(--mount "type=volume,source=$vol,target=/snapshot/$name,readonly")
    done
    ids=$(docker ps --filter "label=com.docker.compose.project=$project" --format '{{.ID}}')
    active=()
    if [[ -n $ids ]]; then mapfile -t active <<< "$ids"; fi
    # Resume precisely the containers that were running, including on a broken SSH pipe.
    resume() {
      if (( ${#active[@]} )); then docker start "${active[@]}" >&2; fi
    }
    trap resume EXIT
    if (( ${#active[@]} )); then docker stop -t 90 "${active[@]}" >&2; fi
    running=$(docker ps --filter "label=com.docker.compose.project=$project" -q)
    [[ -z $running ]]
    "${helper[@]}" "${mounts[@]}" "$image" --numeric-owner -czf - "${volumes[@]}"
    ;;
  restore)
    [[ ! -e state ]] || { echo "Restore requires a new deployment." >&2; exit 1; }
    existing=$(docker volume ls --format '{{.Name}}')
    if grep -q "^${project}_" <<< "$existing"; then echo 'Refusing to overwrite volumes.' >&2; exit 1; fi
    for name in "${volumes[@]}"; do
      vol=${project}_$name
      docker volume create --label "com.docker.compose.project=$project" \
        --label "com.docker.compose.volume=$name" "$vol" >/dev/null
      mounts+=(--mount "type=volume,source=$vol,target=/snapshot/$name")
    done
    "${helper[@]}" -i --cap-add CHOWN --cap-add FOWNER "${mounts[@]}" "$image" \
      --numeric-owner --same-owner --same-permissions -xzf - "${volumes[@]}"
    echo "Restored data. Reconfigure private settings and deploy the compatible release." >&2
    ;;
  *) exit 2 ;;
esac
