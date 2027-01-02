# Planet Nostalgia on an Azure student VM

This guide uses one Linux VM, Docker Compose, a public GitHub Container Registry (GHCR) image and a shared HTTPS login. You create and delete the Azure resources. GitHub builds the website, API, agent and importer into one image. Its release bundle includes the matching Compose and Nginx files. No provider keys or user records belong in the repository or image.

## 1. Review and publish once

1. Review [the draft PR](https://github.com/nourmedini1/planet_nostalgia/pull/2). Pay particular attention to workflows, the deployment scripts, Docker inputs and dependency changes. Mark it ready only when satisfied. Only the owner account `nourmedini1` can merge after the required `CI / verify` job passes and conversations are resolved. No second person's approval is required.
2. Merge into `master` when ready. Wait for [Publish master image](https://github.com/nourmedini1/planet_nostalgia/actions/workflows/release.yml) to pass. Before Azure is connected the VM workflow records that setup is pending. You can finish these steps before paying for VM compute.
3. In [GitHub Packages](https://github.com/nourmedini1?tab=packages), open `planet-nostalgia` → **Package settings** → **Change visibility** → **Public**. Confirm that the package contains only the release build. GitHub [starts a new package as private and makes the transition to public permanent](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility). Public pulls need no token. Check **Manage Actions access** grants publishing to this repository. Do not grant unrelated repositories access.
4. Save the commit and digest from the workflow summary. **Azure VM controls** appears after its workflow reaches the default branch. The current successful publication supplies the image for **Start and deploy**. The first publication must be public before that button can work.

The [merge restriction](https://github.com/nourmedini1/planet_nostalgia/rules/31088492) and [mandatory CI rule](https://github.com/nourmedini1/planet_nostalgia/rules/31088501) are independent. Collaborators can push feature branches and submit PRs. Protect the owner account with multi-factor authentication. All merged workflow code is trusted. The production environment permits only `master`, and the jobs check the original actor and the user requesting a rerun. Other writers may see the buttons, but their jobs cannot operate the VM.

## 2. Prepare the VM once

In [Azure Portal](https://portal.azure.com/), select your student subscription and check remaining credit, allowed regions, available VM sizes and the displayed price. Use a dedicated resource group such as `planet-demo-rg` for this VM and its network, IP and disk. Keep other projects out of it.

- Create `planet-demo` using Ubuntu Server 24.04 LTS x86-64 with SSH key authentication and the Azure Linux VM agent. Start with [Standard_B2ls_v2](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/bsv2-series) or an available equivalent with two vCPUs and 4 GiB. Check memory during a rehearsal. This is a starting estimate for a small audience.
- Use a persistent Standard SSD managed OS disk with enough room for images and media. Keep Docker's data directory on the managed disk. Avoid ephemeral storage and temporary mount points for user data. No separate database host, load balancer, paid registry or backup service is required.
- Add a [DNS label to the static public IPv4](https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses/). Copy the full generated DNS name from Azure. Allow inbound TCP 80 and 443. Restrict SSH on 22 to your current public IP, and update that rule if your address changes. Keep application, database and Docker daemon ports closed. Allow outbound DNS and HTTPS, including Azure VM agent and registry access.
- Keep the VM agent enabled. Enable automatic guest security updates. Check the estimated total and decline unrelated add-ons. If setup is interrupted, use **Stop** in Azure and confirm **Stopped (deallocated)**.

Verify the SSH host key fingerprint using a trusted Azure console before accepting it on your laptop. Configure an SSH alias such as `planet-demo` for that host, username and private key. Connect, install Git and [Docker Engine with its Compose plugin](https://docs.docker.com/engine/install/ubuntu/), then run the following on the VM. Use a current Docker Compose that supports `!reset`, `start_interval` and `--wait`.

```bash
git clone --branch master --single-branch https://github.com/nourmedini1/planet_nostalgia.git
cd planet_nostalgia
sudo bash scripts/azure/setup-vm.sh
sudoedit /opt/planet-nostalgia/.env
```

Choose a unique, long demo password when prompted. The username is `demo`. The VM stores only the password hash for Nginx. Your normal in-app account password is separate.

Set `SITE_HOST` to the full lowercase Azure DNS name without a protocol or port. Leave `BIND_ADDRESS` as supplied. Set `ANTHROPIC_API_KEY`, `TMDB_READ_TOKEN`, `OPENROUTER_API_KEY` and `SERPER_API_KEY` here only. Choose a Claude model your key can use. Leave `INDEX_CATALOG=off` to avoid paid bulk image and text indexing. The setup script defaults the VM to one simultaneous AI chat to limit memory use. Review the [Let’s Encrypt agreement](https://letsencrypt.org/repository/) before public startup, which accepts it automatically.

**Use the VM workflow for the first start.** Plain `docker compose up` in a checkout uses the [manual configuration](DEPLOY.md) without the demo password. Both modes use the same project name. Do not mix them on the VM.

## 3. Connect GitHub to Azure

In Azure Cloud Shell **Bash**, use a temporary session without persistent storage or use an authenticated Azure CLI with Git and jq on a trusted machine. Check that the selected subscription is the student account. The Spain Central demo uses manual deallocation because the portal did not offer automatic shutdown. Run these commands with your actual group and VM names.

```bash
az account show --query '{subscription:name,id:id}' -o table
git clone --branch master --single-branch https://github.com/nourmedini1/planet_nostalgia.git
cd planet_nostalgia
bash scripts/azure/connect.sh planet-demo-rg planet-demo --manual-shutdown
```

With `--manual-shutdown`, setup skips scheduling and leaves any existing schedule unchanged. After each session, use **VM → Overview → Stop** in Azure or **Stop and deallocate** in GitHub and confirm **Stopped (deallocated)**. Shutting down inside Linux can leave compute charges running. In supported regions, omit the flag to set and verify [automatic shutdown](https://learn.microsoft.com/en-us/azure/virtual-machines/auto-shutdown-vm) at **23:00 Paris time**.

Both modes create a dedicated user-assigned managed identity for GitHub federation, a [custom role](https://learn.microsoft.com/en-us/azure/role-based-access-control/custom-roles-cli) and a role assignment scoped to the named VM. The identity can read VM state, start, deallocate and invoke [Run Command](https://learn.microsoft.com/en-us/azure/virtual-machines/linux/run-command). Run Command executes privileged guest scripts. Anyone who can change trusted deployment code can potentially access the VM's data. Do not attach this identity to the VM itself.

If a provider is unregistered, check `Microsoft.ManagedIdentity` and `Microsoft.Compute` in the selected subscription. Only scheduling requires `Microsoft.DevTestLab`. If Azure refuses a custom role, federation or role assignment, inspect the subscription permissions and policy with the administrator. Allow time for role propagation, then rerun the setup and verify the result. Avoid granting subscription-wide Contributor access.

The script prints four identifiers after checking access. Enter them in **[GitHub Settings → Environments](https://github.com/nourmedini1/planet_nostalgia/settings/environments) → production → Environment secrets**. Add `AZURE_VM_ID` last.

| Secret name | Value |
|---|---|
| `AZURE_CLIENT_ID` | Client ID of the deployment identity |
| `AZURE_TENANT_ID` | Student subscription tenant |
| `AZURE_SUBSCRIPTION_ID` | Student subscription ID |
| `AZURE_VM_ID` | Full Azure resource ID of the VM |

[OpenID Connect](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-azure) provides temporary Azure credentials. Keep SSH private keys, provider keys, demo passwords and database credentials out of GitHub. This repository uses the [immutable OIDC subject format](https://docs.github.com/en/actions/reference/security/oidc). Its configured subject is `repo:nourmedini1@124443571/planet_nostalgia@1485930096:environment:production`. Recheck the subject and workflow guards after renaming or transferring the repository.

## 4. Start, verify and rehearse

Open **[Actions → Azure VM controls](https://github.com/nourmedini1/planet_nostalgia/actions/workflows/vm.yml) → Run workflow**, select `master` and choose an operation.

| Operation | Effect |
|---|---|
| **Start and deploy** | Find the newest successful master publication and check its public digest before starting compute. Wait for the agent, pull the image, start Compose and verify HTTPS and service health. This also redeploys a running VM after key rotation. |
| **Stop and deallocate** | Release VM compute and confirm deallocation. The persistent disk remains attached. |
| **Roll back** | On a running VM, restore the previous healthy application digest and its matching configuration. Existing data stays in place. |

When you merge another PR, GitHub builds and tests the merged revision. Successful publication triggers deployment only if the VM is already running. A skipped offline deployment leaves the image ready for your next start. The deployer checks the release sequence, locks against overlapping updates and keeps the previous healthy digest. Manual rollback does not change the newest published release. Fix or revert a bad change before the next **Start and deploy**. GitHub stores release metadata for up to 90 days. Rerun publication if its artifact has expired.

After a successful run, use a private browser window to open `https://YOUR-AZURE-DNS-NAME/`. Confirm incorrect demo credentials are rejected. Log in using `demo`, then create the Nour account in the app, add a post with a picture, save a show and use `/agent`. Confirm the reply streams, a show card appears and the conversation survives reload. Check the same account, image and chat after a stop and restart. Keep the provider budget caps low. Allow time for certificate issuance and the first background catalog import.

To diagnose a problem, run these commands privately over SSH. Avoid sharing raw logs or settings.

```bash
sudo docker ps -a --filter label=com.docker.compose.project=planet-nostalgia-stack
sudo tail -60 /var/log/planet-rollout.log
sudo docker logs --tail 20 planet-nostalgia-stack-catalog-1
sudo docker stats --no-stream
df -h /var/lib/docker
```

A failed rollout attempts to recover the last healthy release, then reports failure. First boot has no prior release. An interrupted Azure command or VM shutdown warrants checking the state and retrying. An update can briefly interrupt the site or an active chat. Sessions, uploads, chat history and quiz checkpoints persist. The importer runs independently. Check its logs if the library is empty.

For new provider keys edit the private VM settings and run **Start and deploy**. To rotate the shared password, run `sudo bash scripts/azure/setup-vm.sh rotate` in the VM checkout. Confirm the new credentials work. Keep both database images pinned. Increment `deploy/storage-version` for an incompatible data change. Automated releases refuse changed storage versions, database configurations and initialization scripts. Review migration and rollback separately and verify a fresh backup before any such maintenance. Application-only rollback cannot reverse a destructive migration.

## 5. Backup and demo schedule

Run the following from the repository on your **laptop** with Bash, SSH, GnuPG and tar. Use a previously verified SSH host alias with non-interactive sudo for the installed helper. Pick a fresh output filename and keep the encryption passphrase in a password manager.

```bash
bash scripts/azure/data.sh backup planet-demo "$HOME/planet-demo-2027-01-08.gpg"
```

The helper briefly stops this project's running containers, streams a consistent copy to your laptop, and restarts the containers. The encrypted archive includes MongoDB, Qdrant, their credentials and uploads. The tool verifies decryption and the archive listing. Keep API keys and site settings separately in a password manager. Certificates, provider keys and demo passwords are excluded. Never commit the backup. Keep the deployed digest from `sudo cat /opt/planet-nostalgia/state` alongside it.

For a restore drill, use a **separate, empty Docker host** with the same CPU architecture, a verified SSH alias, and the VM setup script already run. Restore before the first deployment. The helper refuses an existing production project or populated volumes.

```bash
bash scripts/azure/data.sh restore planet-restore "$HOME/planet-demo-2027-01-08.gpg"
```

Use a compatible release with the original database versions. For an isolated local drill on that empty host, use the matching Git revision, copy `.env.example` to a private `.env` with a blank `SITE_HOST` and no provider keys, then start the [manual stack](DEPLOY.md). Check a sample sign-in, post, media file and saved conversation. Never restore an untrusted archive. After an interrupted restore use a fresh target and preserve the original backup.

- **January 2** — Set up the VM, rehearse, back up and deallocate it.
- **January 3–7** — Leave it deallocated between checks. [Azure stops compute billing in this state](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing). Storage and networking charges may continue.
- **Friday, January 8** — Start about 30 minutes early. Verify login, chat, upload and catalog. Back up and verify the restore before stopping the VM. For the Spain Central demo, manually deallocate at midnight after the presentation (00:00 Paris time on January 9) and confirm **Stopped (deallocated)**.
- **Saturday, January 9** — Verify backup access before deletion. Remove the four environment secrets to disable Azure operations. Review resource group contents yourself. Delete only the dedicated demo group and confirm that the VM, public IP, network, managed disks, schedule and deployment identity are gone. Check for an unused custom role named `Planet demo deploy planet-demo-rg planet-demo` and remove it once its assignments are gone. Revoke demo provider keys. No workflow deletes Azure resources.
