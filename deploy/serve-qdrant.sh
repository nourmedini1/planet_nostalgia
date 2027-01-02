#!/bin/sh
set -eu
QDRANT__SERVICE__API_KEY=$(cat /run/qdrant/key)
test -n "$QDRANT__SERVICE__API_KEY"
export QDRANT__SERVICE__API_KEY
exec /qdrant/qdrant
