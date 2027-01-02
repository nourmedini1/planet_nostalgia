#!/usr/bin/env bash
# Runs only on a GitHub-hosted runner in the protected production environment.
set -euo pipefail
cd "$(dirname "$0")"
: "${AZURE_VM_ID:?Missing production VM ID}" "${GITHUB_SHA:?Missing revision}"
[[ $GITHUB_REPOSITORY = nourmedini1/planet_nostalgia && $GITHUB_REF = refs/heads/master &&
   $GITHUB_ACTOR_ID = 124443571 && $GITHUB_TRIGGERING_ACTOR = nourmedini1 ]] || exit 1
[[ $AZURE_VM_ID =~ ^/subscriptions/[^/]+/resourceGroups/[^/]+/providers/Microsoft.Compute/virtualMachines/[^/]+$ ]] || exit 1
action=${1:-}
status() {
  az vm get-instance-view --ids "$AZURE_VM_ID" --query "instanceView.statuses[?starts_with(code, 'PowerState/')].code | [0]" -o tsv
}
wait_for() {
  for _ in {1..60}; do
    if [[ $(status) = "PowerState/$1" ]]; then return; fi
    sleep 10
  done
  echo "VM did not reach $1." >&2
  exit 1
}
state=$(status)
case "$action" in
  stop)
    if [[ $state != PowerState/deallocated && $state != PowerState/deallocating ]]; then
      az vm deallocate --ids "$AZURE_VM_ID" --no-wait
    fi
    wait_for deallocated
    echo 'Confirmed VM deallocation.'
    exit 0 ;;
  auto)
    if [[ $state = PowerState/* && $state != PowerState/running ]]; then
      echo 'Release published. The VM is offline and will stay off.'
      exit 0
    fi
    [[ $state = PowerState/running ]] || exit 1
    head=$(gh api "repos/$GITHUB_REPOSITORY/branches/master" --jq .commit.sha)
    if [[ $head != "$PUBLISHED_SHA" ]]; then
      echo 'A newer master revision is available. Skipping this deployment.'
      exit 0
    fi
    read -r digest revision sequence < <(python3 latest.py)
    if [[ $revision != "$PUBLISHED_SHA" ]]; then echo "Superseded publication skipped."; exit 0; fi ;;
  start)
    # Resolve a trusted release and confirm anonymous access before spending VM credits.
    read -r digest revision sequence < <(python3 latest.py) ;;
  rollback)
    [[ $state = PowerState/running ]] || { echo 'Rollback requires a running VM.' >&2; exit 1; } ;;
  *) exit 2 ;;
esac
args=rollback
if [[ $action != rollback ]]; then
  [[ $digest =~ ^sha256:[a-f0-9]{64}$ && $revision =~ ^[a-f0-9]{40}$ && $sequence =~ ^[1-9][0-9]{0,12}$ ]] || exit 2
  # The release job authenticated to push in a different runner. This check is anonymous.
  docker manifest inspect "ghcr.io/nourmedini1/planet-nostalgia@$digest" >/dev/null ||
    { echo "Check the image is public in GitHub Packages before starting." >&2; exit 1; }
  args="deploy ${digest#sha256:} $revision $sequence"
fi
if [[ $action = start && $state != PowerState/running ]]; then
  if [[ $state = PowerState/deallocating ]]; then wait_for deallocated; fi
  if [[ $state = PowerState/stopping ]]; then wait_for stopped; fi
  if [[ $state != PowerState/starting ]]; then az vm start --ids "$AZURE_VM_ID" --no-wait; fi
  wait_for running
fi

# Run Command can report provisioning success even when a guest script failed.
# Only accept a fresh completion marker printed after the deployment check.
for _ in {1..36}; do
  ready=$(az vm get-instance-view --ids "$AZURE_VM_ID" --query 'instanceView.vmAgent.statuses[0].code' -o tsv)
  [[ $ready = ProvisioningState/succeeded ]] && break
  sleep 5
done
[[ $ready = ProvisioningState/succeeded ]] || { echo 'VM agent unavailable.' >&2; exit 1; }
marker="PN_OK_$(cat /proc/sys/kernel/random/uuid)"
command_file=$(mktemp)
trap 'rm -f "$command_file"' EXIT
{
  cat <<'WRAPPER'
#!/bin/sh
set -eu
umask 077
script=$(mktemp)
trap 'rm -f "$script"' EXIT
cat > "$script" <<'PN_ROLLOUT'
WRAPPER
  cat rollout.sh
  echo PN_ROLLOUT
  echo "bash \"\$script\" $args > /var/log/planet-rollout.log 2>&1"
  echo "echo $marker"
} > "$command_file"
out=$(az vm run-command invoke --ids "$AZURE_VM_ID" --command-id RunShellScript \
  --scripts "@$command_file" --query 'value[].message' -o tsv)
if [[ $out != *"$marker"* ]]; then
  echo 'Deployment failed or could not be confirmed. Inspect /var/log/planet-rollout.log on the VM.' >&2
  exit 1
fi
echo "VM verified after $action."
