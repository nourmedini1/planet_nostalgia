#!/usr/bin/env bash
# Run once as the subscription owner in Azure Cloud Shell (Bash) after creating the VM.
# Configure VM access and, unless skipped, a nightly shutdown schedule.
set -euo pipefail
umask 077
if [[ $# != 2 && ! ( $# = 3 && $3 = --manual-shutdown ) ]]; then
  echo "Usage: $0 RESOURCE_GROUP VM_NAME [--manual-shutdown]" >&2
  exit 2
fi
group=$1
machine=$2
[[ $group =~ ^[a-zA-Z0-9._-]+$ && $machine =~ ^[a-zA-Z0-9-]+$ ]] || exit 2
sub=$(az account show --query id -o tsv)
tenant=$(az account show --query tenantId -o tsv)
scope=$(az group show -n "$group" --query id -o tsv)
vm=$(az vm show -g "$group" -n "$machine" --query id -o tsv)
region=$(az vm show --ids "$vm" --query location -o tsv)
[[ -n $vm && -n $scope && -n $region ]]
identity="planet-actions-$machine"
role="Planet demo deploy $group $machine"
subject='repo:nourmedini1@124443571/planet_nostalgia@1485930096:environment:production'
echo "Configuring $machine in $group ($region)."
if [[ ${3:-} = --manual-shutdown ]]; then
  echo 'Skipping schedule setup. Stop and deallocate the VM after each use.' >&2
else
  # The Windows time zone ID covers Paris and observes daylight saving.
  schedule="https://management.azure.com$scope/providers/Microsoft.DevTestLab/schedules/shutdown-computevm-$machine?api-version=2018-09-15"
  az rest --method put --uri "$schedule" --body "$(jq -cn --arg vm "$vm" --arg region "$region" '
    {location:$region,properties:{status:"Enabled",taskType:"ComputeVmShutdownTask",
    dailyRecurrence:{time:"2300"},timeZoneId:"Romance Standard Time",targetResourceId:$vm,
    notificationSettings:{status:"Disabled",timeInMinutes:30}}}')" -o none
  az rest --method get --uri "$schedule" | jq -e --arg vm "$vm" '
    .properties | .status=="Enabled" and .dailyRecurrence.time=="2300" and
    .timeZoneId=="Romance Standard Time" and .targetResourceId==$vm' >/dev/null
  echo 'Verified 23:00 Paris auto-shutdown.'
fi

# Dedicated federation only. Do not attach this identity to the VM or containers.
if ! az identity show -g "$group" -n "$identity" -o none 2>/dev/null; then
  az identity create -g "$group" -n "$identity" -l "$region" -o none
fi
principal=$(az identity show -g "$group" -n "$identity" --query principalId -o tsv)
client=$(az identity show -g "$group" -n "$identity" --query clientId -o tsv)
az identity federated-credential create -g "$group" --identity-name "$identity" -n planet-production \
  --issuer 'https://token.actions.githubusercontent.com' --subject "$subject" \
  --audiences api://AzureADTokenExchange -o none

permissions=$(jq -cn --arg scope "$scope" --arg name "$role" '
  {Name:$name,IsCustom:true,Description:"Control one Planet Nostalgia demo VM from GitHub.",
   Actions:["Microsoft.Compute/virtualMachines/read","Microsoft.Compute/virtualMachines/instanceView/read",
            "Microsoft.Compute/virtualMachines/start/action","Microsoft.Compute/virtualMachines/deallocate/action",
            "Microsoft.Compute/virtualMachines/runCommand/action"],
   NotActions:[],AssignableScopes:[$scope]}')
role_id=$(az role definition list --name "$role" --scope "$scope" --query '[0].name' -o tsv)
if [[ -z $role_id ]]; then
  role_id=$(az role definition create --role-definition "$permissions" --query name -o tsv)
fi
[[ -n $role_id && -n $principal && -n $client ]]
az role definition list --name "$role_id" --scope "$scope" | jq -e --argjson expected "$permissions" '
  length==1 and .[0].roleType=="CustomRole" and .[0].assignableScopes==$expected.AssignableScopes and
  (.[0].permissions | length==1 and (.[0].dataActions // [])==[] and
   (.[0].actions|sort)==($expected.Actions|sort))' >/dev/null
assigned() {
  az role assignment list --scope "$vm" --fill-principal-name false --fill-role-definition-name false |
    jq -e --arg p "$principal" --arg r "$role_id" --arg vm "$vm" '
      any(.[]; .principalId==$p and (.scope|ascii_downcase)==($vm|ascii_downcase) and
      (.roleDefinitionId|endswith("/"+$r)))' >/dev/null
}
if ! assigned; then
  az role assignment create --role "$role_id" --assignee-object-id "$principal" \
    --assignee-principal-type ServicePrincipal --scope "$vm" -o none
fi
for _ in {1..12}; do
  if assigned; then break; fi
  sleep 5
done
assigned || { echo "Check permission to assign the custom role to this VM." >&2; exit 1; }
echo 'Verified VM-scoped role assignment. Set these four production environment secrets in GitHub.'
printf 'AZURE_CLIENT_ID=%s\nAZURE_TENANT_ID=%s\nAZURE_SUBSCRIPTION_ID=%s\nAZURE_VM_ID=%s\n' \
  "$client" "$tenant" "$sub" "$vm"
