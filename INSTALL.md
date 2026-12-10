# Install Gather 1.1.10

Use Docker Engine with the Docker Compose plugin on `linux/amd64` or
`linux/arm64`. Runtime configuration uses `GATHER_*` environment names.
If your installation still uses legacy configuration names or the old SSO
callback, follow the [configuration migration](#configuration-migration)
before upgrading.

## Separate local accounts or OIDC

The [encrypted Compose setup](https://gather.daredevilbear.dev/gather/setup/)
initializes a protected administrator and the complete dashboard, notification
and recovery stack. With all three OIDC settings absent, supply
`GATHER_LOCAL_ADMIN_USERNAME` (default `admin`) and a unique
`GATHER_LOCAL_ADMIN_PASSWORD` of 12–1024 characters. There is no default password.
Additional local accounts are created in Users & access; users change their own
passwords in My preferences. Credentials use individually salted scrypt hashes in
`config/.gather-users.sqlite`; include it in full backups.

Complete OIDC configuration selects OIDC alone; partial configuration is rejected.
Existing shared-password accounts remain supported. Shared-password verification
uses salted scrypt, accepts 1–1024 characters, and allows two concurrent checks
per app process; excess concurrent attempts fail and may be retried. Changing from
local accounts to OIDC requires an operator migration and restart, and does not transfer roles
or dashboards between identities. Editing seed inputs does not change an existing
installation. See [System settings](https://gather.daredevilbear.dev/gather/system/#adding-oidc-after-local-setup).

## Dashboard with shared-password authentication

Use the `v1.1.10` source checkout with the `1.1.10` images, or pin the immutable
digests recorded in the release notes. The example selects `1.1.10` by default.
From the repository root:

```sh
cp .env.example .env
chmod 600 .env
mkdir -p config
# Linux bind mounts must be writable by the image's unprivileged UID/GID.
sudo chown 1001:1001 config
openssl rand -base64 32  # use this as GATHER_AUTH_SECRET
openssl rand -base64 32  # use a different value as GATHER_AUTH_PASSWORD
```

Edit `.env` with the two generated secrets, your external HTTPS origin and exact
hostname. The sample uses password authentication with the shared `gather`
identity; `GATHER_ADMIN_IDS=gather` grants that identity administrator access.
For distinct users, use the encrypted local-account setup or OIDC as described below.

```sh
docker compose --env-file .env -f deploy/compose.example.yaml config --quiet
docker compose --env-file .env -f deploy/compose.example.yaml pull
docker compose --env-file .env -f deploy/compose.example.yaml up -d
```

The example binds port 3000 to loopback only. Configure your own HTTPS reverse
proxy to forward your external hostname to `http://127.0.0.1:3000`, preserving
`Host`, `X-Forwarded-Host` and `X-Forwarded-Proto`. A proxy in another container
needs a shared private Docker network instead of host loopback. Keep its routing
restricted to the dashboard. This repository does not configure DNS, tunnels,
certificates, or your proxy infrastructure.

Open your external URL and sign in. Use Dashboard settings to configure the
shared dashboard. Configuration and account databases persist in `config/`.
The example does not mount a Docker socket or enable the privileged controller.
The public release images can be pulled anonymously; no GitHub credentials are
needed for installation.

## OIDC and multiple users

Set `GATHER_OIDC_ISSUER`, `GATHER_OIDC_CLIENT_ID`, and
`GATHER_OIDC_CLIENT_SECRET` in `.env`, keep the session secret, clear the password,
and set `GATHER_ADMIN_IDS` to your administrator's stable provider subject. OIDC
configuration selects SSO instead of password login. Set
`GATHER_OIDC_PROVIDER_ID=gather-oidc` and register:

```text
https://gather.example.com/api/auth/callback/gather-oidc
```

Replace the sample hostname with yours. Gather uses this callback by default;
`GATHER_OIDC_PROVIDER_ID`, if set, must be `gather-oidc`. Register the callback at
your identity provider before upgrading, then start a fresh sign-in flow. The
example Compose forwards the callback selection from `.env`.

Use verified email claims and distinct
subjects. Users & access manages Gather roles and personal dashboards; it does
not create identity-provider accounts. Validate administrator and viewer access
before adopting the instance. See [Setup](https://gather.daredevilbear.dev/gather/setup/).

## Optional components

The dashboard runs without either companion. To enable the inbox and Web Push,
use `ghcr.io/daredevilbear/gather-notifications:1.1.10` and follow
[Notifications](https://gather.daredevilbear.dev/gather/notifications/) for ntfy,
authenticated same-origin `/gather-notifications/` routing, session lookup,
origin validation, and a writable `/data` volume for its unprivileged UID 1001.
Web Push requires HTTPS and a supported installed app/device. The generic
[nginx routing template](deploy/nginx-docker.conf) is for a separate private
network containing services named `gather` and `notifications`; it is not a
complete HTTPS deployment.

For encrypted integration variables, mount a separately generated 32-byte app
key at `/run/secrets/gather-app-key` and follow
[Administration](https://gather.daredevilbear.dev/gather/administration/).
For encrypted system settings and supervised authentication rollback, follow
[System settings](https://gather.daredevilbear.dev/gather/system/), including
separate keys, `/system-data` persistence, and the optional controller's authority.
Use `ghcr.io/daredevilbear/gather-system-controller:1.1.10`; review
[the controller example](system/compose-controller.example.yaml) before mounting
a Docker socket. These components require operator configuration and are not
started by the dashboard example.

The controller requires the gateway container to be running. If the gateway has a
Docker health check, the controller also requires it to be healthy before it can
confirm a settings activation or restore. The encrypted quickstart checks both
upstream services through a loopback-only Caddy listener. For a custom gateway,
use a Docker health check that exercises its routes to Gather.

## Upgrades, source builds, and backups

Gather 1.1.10 reports when the controller is running and maintenance is
blocked. Follow the [manual recovery runbook](https://gather.daredevilbear.dev/gather/troubleshooting/#controller-reports-manual-maintenance-recovery)
if an interrupted operation requires operator action. Upgrade the dashboard
and enabled companions together using the immutable image set in the release.
Existing 1.1.x installations can upgrade in place. Preserve configuration,
SQLite databases, notification subscriptions, and keys. See the
[1.1.10 release notes](CHANGELOG.md#1110).

TrueNAS v2 requires verified HTTPS. All integrations using the shared HTTP
widget proxy also verify upstream certificates and hostnames. Before upgrading,
check each configured HTTPS integration against the subject alternative names
on its certificate. Use a matching DNS name or an IP address listed on the
certificate that reaches the intended service. For a private CA, mount the PEM
bundle read-only and set `NODE_EXTRA_CA_CERTS` to its container path before
starting the app. Review configured shared passwords against the limits above.

Pin the three image digests listed in the release notes for repeatability. The
`latest` channel follows released `main`; `dev` follows development. A version tag
is immutable, and `sha-<full commit SHA>` identifies the source revision.

The complete backup wizard in Dashboard Settings captures Gather-managed state
and keys with the app and notification writers paused. It requires the compatible
controller, supported UID 1001 mounts, the same public origin and app version for
restore, and a separately saved passphrase. Restore uses fresh sign-in confirmation
and automatic rollback. External identity providers, ntfy history, custom mounted
assets and integration credential files outside Gather state need separate backups.
See [Operations](https://gather.daredevilbear.dev/gather/operations/).

Back up `config/`, account/variable/system SQLite databases, uploaded icons,
notification `/data`, and keys using the coordinated offline procedure in
[Operations](https://gather.daredevilbear.dev/gather/operations/). The editor's
configuration export does not include every database or encryption key. Test
restoration in an isolated instance before upgrading. Roll back the image and
its matching state backup together when a state migration requires it.

For a local source build, run `docker build -t gather:review .` from the release
checkout and set the example's image to `gather:review`. Build optional companions
with `docker build -t gather-notifications:dev notifications` and
`docker build -t gather-system-controller:dev system`. Source development uses
Node.js 22.13 or newer and pnpm 11.19.0; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Configuration migration

If you are upgrading a Homepage-derived private build that still uses legacy
configuration names or the old SSO callback, migrate the configuration before
replacing images.

1. Stop the dashboard, notifications and controller. Back up configuration,
   databases, notification data and encryption keys using the offline procedure
   in [Operations](https://gather.daredevilbear.dev/gather/operations/).
2. From the new source checkout, preview the environment-prefix migration with
   Node.js 22.13 or newer. Use your actual configuration and `.env` paths:

   ```sh
   node scripts/migrate-config-prefix.cjs --from-prefix HOMEPAGE_ \
     --config-dir /path/to/config --env-file /path/to/.env
   ```

   If encrypted variables or system settings exist, add
   `--app-key-file /path/to/gather-app-key`; for system settings also add
   `--system-dir /path/to/system-data`. The helper migrates YAML placeholders,
   `.env` keys, encrypted variables, personal dashboard placeholders and both
   active and rollback app vault records. It re-encrypts variables with their
   new names, selects the Gather callback, preserves secret values and access
   identities, and rejects collisions.
   Preview changes no files. To apply, repeat with `--apply` and
   `--backup-dir /path/to/new-private-backup` outside the migrated directories.
   Keep the backup and original keys. If applying fails, restore every file
   listed in its `manifest.json`, removing current SQLite `-wal`/`-shm` files
   and restoring their saved copies if present,
   before restarting any component. Never run the helper against live writers.

3. Update your Compose environment keys from `HOMEPAGE_*` to `GATHER_*` too;
   renaming `.env` keys alone does not change keys declared inside Compose.
   Rename `homepage.*` discovery labels to `gather.*`, and
   `gethomepage.dev/*` Kubernetes annotations to `gather.daredevilbear.dev/*`.
   Update external placeholders to `GATHER_VAR_*` / `GATHER_FILE_*`, MCP resource
   URIs to `gather://config/`, the documentation tool to `gather_docs`, and custom
   token headers to `x-gather-mcp-token`.
4. Register `/api/auth/callback/gather-oidc` at the identity provider and set
   `GATHER_OIDC_PROVIDER_ID=gather-oidc`. Remove any old callback selection.
   Start a fresh sign-in flow after the upgrade. OIDC subjects remain unchanged.
   For an existing shared-password account, set
   `GATHER_PASSWORD_USER_ID=homepage` and retain its existing `GATHER_ADMIN_IDS`
   value to preserve access and its personal dashboard. New installations use
   the `gather` identity. This value is operator configuration, not a built-in
   legacy alias.
5. Start the upgraded components together, refresh installed apps to update the
   notification worker, and verify administrator/viewer access, service
   discovery, variables and notifications. Custom notification senders must use
   `GATHER_OPEN_NOTIFICATION`; the previous event name is removed.

Help links in the application and MCP now use
[Gather documentation](https://gather.daredevilbear.dev/).
