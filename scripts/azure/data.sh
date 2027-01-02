#!/usr/bin/env bash
# Run on a trusted laptop. The passphrase never leaves the laptop.
set -euo pipefail
umask 077
[[ $# = 3 && $2 =~ ^[a-zA-Z0-9][a-zA-Z0-9@._-]*$ ]] ||
  { echo "Usage: $0 backup|restore SSH_HOST FILE.gpg" >&2; exit 2; }
remote=(ssh -T -o StrictHostKeyChecking=yes "$2" sudo -n /opt/planet-nostalgia/volumes.sh)
file=$3
if [[ -t 0 ]]; then GPG_TTY=$(tty); export GPG_TTY; fi
case "$1" in
  backup)
    [[ ! -e $file ]] || { echo "Choose a new backup filename." >&2; exit 1; }
    tmp=$(mktemp "$file.XXXXXX")
    trap 'rm -f -- "$tmp"' EXIT
    "${remote[@]}" backup | gpg --symmetric --cipher-algo AES256 --compress-algo none --output - > "$tmp"
    gpg --quiet --decrypt -- "$tmp" | tar -tzf - >/dev/null
    ln -- "$tmp" "$file"
    echo "Encrypted archive verified. Test a restore before deleting the VM."
    ;;
  restore)
    # Verify the full encrypted file and archive before creating any remote volumes.
    gpg --quiet --decrypt -- "$file" | tar -tzf - >/dev/null
    gpg --quiet --decrypt -- "$file" | "${remote[@]}" restore
    ;;
  *) exit 2 ;;
esac
