#!/usr/bin/env bash
# On an ephemeral GitHub-hosted runner. Never read a developer's .env.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} = true && ! -e .env ]]
export COMPOSE_PROJECT_NAME="pn-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" MONGO_USER=test MONGO_PASSWORD
MONGO_PASSWORD=$(openssl rand -hex 24)
databases=(docker compose --env-file .env.example -f compose.dev.yaml)
trap '"${databases[@]}" down -v' EXIT
"${databases[@]}" up -d --wait --wait-timeout 120
npm ci --no-fund --no-audit
npm run lint
npm run typecheck
npm test
npm audit --omit=dev --audit-level=high
shellcheck scripts/azure/*.sh scripts/ci.sh scripts/compose-check.sh deploy/nginx/start.sh
python3 -m unittest discover -s tests -p 'test_deployment.py'
docker compose --env-file .env.example config -q
DEMO_AUTH_FILE=.env.example PN_IMAGE=ci:test docker compose --env-file .env.example -f compose.yaml -f compose.azure.yaml config -q
docker build --build-arg "REVISION=$GITHUB_SHA" -t "planet-ci:$GITHUB_SHA" .
docker run --rm --network none --entrypoint sh "planet-ci:$GITHUB_SHA" -ec '
  test ! -f /app/.env && test ! -d /app/.uploads
  test -s /release/compose.azure.yaml
  test -s /release/deploy/storage-version
  test -s /release/scripts/compose-check.sh
  node -e "import(\"@anthropic-ai/claude-agent-sdk\")"
'
