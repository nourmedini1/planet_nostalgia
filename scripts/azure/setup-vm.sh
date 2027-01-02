#!/usr/bin/env bash
# Run once as root on the VM from a reviewed checkout.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
home=/opt/planet-nostalgia
[[ $EUID = 0 && $(uname -m) = x86_64 ]] || { echo "Use sudo on Ubuntu x86-64." >&2; exit 1; }
docker compose version
docker info >/dev/null
for program in python3 flock openssl; do command -v "$program" >/dev/null; done
install -d -m 700 "$home"
if [[ ! -f $home/.env ]]; then
  install -m 600 .env.example "$home/.env"
  sed -i 's/^MAX_CONCURRENT_CHATS=.*/MAX_CONCURRENT_CHATS=1/' "$home/.env"
fi
if [[ ! -f $home/demo.htpasswd || ${1:-} = rotate ]]; then
  # openssl prompts twice on the terminal. No password in shell history or process arguments.
  echo "Choose a unique, long password for the shared demo login (username demo)."
  hash=$(openssl passwd -6)
  printf 'demo:%s\n' "$hash" > "$home/demo.htpasswd"
  chown 101:101 "$home/demo.htpasswd"
  chmod 400 "$home/demo.htpasswd"
fi
install -m 700 scripts/azure/volumes.sh "$home/volumes.sh"
echo "Edit $home/.env, including SITE_HOST and provider keys. Keep the file private."
