# Deploy Planet Nostalgia on one Linux VM

> For the password-protected Azure demo, follow the [GitHub Actions setup](AZURE.md). These manual commands run without the demo login and share the same default volume names. Use one deployment method per host.

Install Git and [Docker Engine with the Compose plugin](https://docs.docker.com/engine/install/ubuntu/). Use a current Engine and Compose with BuildKit and health check start intervals. Tested on Linux x86-64 with Engine 29 and Compose 5. The host needs no Node.js, npm, database, Nginx or certificate packages.

## First boot

Give the VM a stable public IPv4 address. A DNS name pointing to that address also works. Allow inbound TCP 80 and 443 for web traffic and certificate validation. Restrict SSH to your own address or a private management network. Keep 3000, 6333, 6334 and 27017 closed. Never expose the Docker daemon. Public HTTPS needs a reachable address and outbound DNS and HTTPS.

On a **fresh clone**, run these commands from a regular account with Docker access.

```bash
git clone --branch feature/nextjs-backend --single-branch https://github.com/nourmedini1/planet_nostalgia.git
cd planet_nostalgia
install -m 600 .env.example .env
```

Open `.env` in your editor. Keep the existing file when upgrading. The `install` command above is for a new deployment only.

1. Set `SITE_HOST` to the actual DNS name or public IPv4 alone, without a scheme, port or path. Leave the template’s `BIND_ADDRESS` line in place. It expands to all IPv4 interfaces when a site host is set. With a blank site host the stack listens on loopback only at [http://localhost](http://localhost).
2. Paste the raw API keys on their own lines. Use a separate production key for each provider, ideally with a spending limit. Never prefix these variables with `NEXT_PUBLIC_`, put them in Git, or pass them in shell commands. Compose reads provider values directly from the project’s private `.env` file. Leave development database settings alone.
3. For public hosting, review [Let’s Encrypt’s agreement](https://letsencrypt.org/repository/). Configuring a public host enables Nginx’s automatic acceptance of the subscriber agreement for issuance. Keep both standard ports available. With a DNS name, remove stale DNS records, including IPv6 records pointing somewhere else.

```bash
docker compose up -d
docker compose ps -a
docker compose logs --tail=20 catalog nginx
```

Visit `https://<SITE_HOST>/` and `https://<SITE_HOST>/agent`. [Nginx ACME](https://nginx.org/en/docs/http/ngx_http_acme_module.html) handles HTTP validation, certificate requests, renewal and redirects. A public IPv4 uses the [short-lived IP certificate profile](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability/). A browser may fail the handshake while the first certificate is pending. Check DNS, public ports and Nginx logs if this persists. The server never falls back to public plaintext login.

Once the five long-running services are healthy, verify with the included read-only check.

```bash
sh scripts/compose-check.sh
```

It checks service health, private ports, database permissions, the agent executable and SDK, proxy headers and the served page. In public mode it also verifies the TLS chain and hostname from inside Docker. Test the public URL from another network to confirm the firewall and DNS. These checks do not spend provider credits or validate provider accounts.

## What runs

| Service | Purpose |
| --- | --- |
| `nginx` | Only published ports. Terminates HTTPS, limits request sizes and rates, forwards streaming responses immediately and balances normal traffic by least connections. |
| `app` | Next.js website, API and the single chat owner. Handles provider requests, conversation recovery, Stop, quizzes and account deletion. |
| `web` | Same build, serving pages and ordinary APIs without provider credentials. Shares sessions and uploads. Can serve the local library during primary downtime. |
| `mongo`, `qdrant` | Authenticated data services on an internal network. Only the application and importer join both networks. |
| `setup` | A networkless job creates random persistent credentials, prepares data directories and copies only allowlisted keys to the relevant volumes. A successful exit is expected. |
| `catalog` | Background import from TMDB or TVmaze. Skips completed titles on the next start. A successful exit is expected. |

The proxy can continue serving ordinary pages, account lookups and social traffic on a surviving instance. Chat, provider-powered features and account deletion require the primary. Do not scale `app` beyond one instance. Both instances use the same build and MongoDB sessions. This is one VM with one copy of each database. VM or disk failure can still interrupt the whole service.

## Keys and costs

| Setting | Effect |
| --- | --- |
| `ANTHROPIC_API_KEY` | Enables live Claude chat and AI features in the default `AGENT_MODE=auto`. Select a model your account can access with `ANTHROPIC_MODEL`. Set `AGENT_MODE=catalog` to keep Claude off. |
| `OPENROUTER_API_KEY` | Enables embeddings, semantic memory and optional Jev routing. |
| `TMDB_READ_TOKEN` | Enables TMDB catalog metadata and regional watch listings. Without it, startup uses TVmaze. |
| `SERPER_API_KEY` | Enables web search for remembered details. |
| `SEED_LIMIT` | Defaults to 100 title queries. Some may have no unique provider match. The library fills while the site is running. |
| `INDEX_CATALOG` | Defaults to `off` to avoid bulk charges. Choose `text` or `images` before starting to also index the library through OpenRouter. The latter includes text and available character portraits. |
| `MAX_CONCURRENT_CHATS` | Defaults to two active Claude turns on the VM. Nginx also limits chat and personalization requests per address and across the site. |

Public guests can use chat. Rate limits allow short bursts and do not enforce a dollar budget. Set provider-side caps or alerts before sharing the URL. Lookups and conversations can make paid calls even when bulk indexing is off. You can try a smaller initial import with `SEED_LIMIT=5`. If a provider fails, inspect the catalog logs and retry. The site can serve existing data while an import fails.

```bash
docker compose logs --tail=40 catalog
docker compose run --rm --no-deps catalog
```

For manual reindexing after a model change or vector storage restore, these **paid** commands use the already deployed image.

```bash
docker compose run --rm --no-deps catalog catalog.cjs reindex --images
docker compose run --rm --no-deps catalog catalog.cjs memory
```

## Maintenance

Keep the same directory, Compose project name and volumes when updating. Back up before changing versions. A restart can interrupt an active chat. Reopen the conversation to resume saved activity.

```bash
git pull --ff-only
docker compose up -d --build --force-recreate
```

To rotate provider keys, edit the existing `.env` securely, keep mode 600, and run the following. Check the new key works before revoking the old one. A plain restart does not re-run the setup job with a replaced file.

```bash
docker compose up -d --force-recreate setup app web nginx catalog
sh scripts/compose-check.sh
```

Use `docker compose down` to stop without deleting named volumes. **Never add `-v` on a deployment with data.** Stop the stack for a consistent disk snapshot. Back up the entire persistent Docker data disk, the project configuration and the private `.env` together, encrypted and off the VM. Test restoring to an isolated machine. The MongoDB data and generated credential volumes must stay together. The original development database and local uploads are separate and are never copied to the VM automatically.

## Security boundary

- The image build allowlists source files. Provider keys are absent from build inputs, image layers and Compose service environments. Only setup mounts the original `.env` as a [file secret](https://docs.docker.com/compose/how-tos/use-secrets/). The primary receives provider keys and the catalog job receives TMDB and OpenRouter. Nginx and the secondary receive none.
- Running services use non-root users, read-only root filesystems, dropped capabilities, bounded memory and logs, and no Docker socket. MongoDB grants the app only `readWrite` on its database. Qdrant requires an API key. Both databases use private bridge traffic within the VM.
- Secret files and volumes are plaintext to the host administrator. Anyone with root or Docker control can read them. A compromised process can read secrets it legitimately uses. Restrict Docker access, encrypt the disk and backups, and patch the host and pinned container images regularly.
- Azure SSH settings, network security groups, host updates, disk encryption and backup scheduling are VM tasks. They are outside Compose. [Docker’s firewall behavior](https://docs.docker.com/engine/network/packet-filtering-firewalls/) makes independent cloud ingress rules important. If a VM identity is added, limit its roles and block unneeded container access to the Azure metadata service.
