#!/bin/sh
set -eu
umask 077
cd /etc/planet
# Only the TLS server includes this file. The VM fails closed on a missing login.
: > /tmp/access.conf
if [ "${DEMO_AUTH:-}" = required ]; then
  if [ -z "$SITE_HOST" ] || [ ! -s /run/secrets/demo_auth ]; then
    echo 'Configure the HTTPS hostname and demo login before starting Nginx.' >&2
    exit 1
  fi
  printf '%s\n' 'auth_basic "Planet Nostalgia demo";' 'auth_basic_user_file /run/secrets/demo_auth;' > /tmp/access.conf
fi
if [ -z "$SITE_HOST" ]; then
  if [ "$BIND_ADDRESS" != 127.0.0.1 ]; then
    echo "Set SITE_HOST to a DNS name or public IPv4 address before exposing the site." >&2
    exit 1
  fi
  cp local.conf /tmp/site.conf
else
  # Only substitute the validated hostname. Keep all Nginx request variables intact.
  case "$SITE_HOST" in
    *[!a-z0-9.-]*|.*|*..*|*.) echo "Invalid SITE_HOST. Use a lowercase hostname without a port." >&2; exit 1 ;;
  esac
  profile=''
  if echo "$SITE_HOST" | grep -Eq '^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])$'; then
    profile='profile shortlived require;'
  elif ! echo "$SITE_HOST" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'; then
    echo "SITE_HOST must be a DNS name or public IPv4 address." >&2
    exit 1
  fi
  export profile
  # shellcheck disable=SC2016
  envsubst '$SITE_HOST $profile' < https.conf > /tmp/site.conf
fi
exec nginx -c /etc/planet/nginx.conf -g 'daemon off;'
