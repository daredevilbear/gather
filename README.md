# Gather

[![Dashboard image downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fdaredevilbear%2Fgather&query=downloadCount&label=dashboard%20downloads&logo=docker)](https://github.com/daredevilbear/gather/pkgs/container/gather)
[![Notification image downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fdaredevilbear%2Fgather-notifications&query=downloadCount&label=notifications%20downloads&logo=docker)](https://github.com/daredevilbear/gather/pkgs/container/gather-notifications)
[![Controller image downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fdaredevilbear%2Fgather-system-controller&query=downloadCount&label=controller%20downloads&logo=docker)](https://github.com/daredevilbear/gather/pkgs/container/gather-system-controller)

Gather is a self-hosted dashboard with service integrations, visual configuration,
user accounts, personal dashboards, and notifications. It is based on
[Homepage](https://github.com/gethomepage/homepage), with native Gather features
built on the inherited dashboard and widget system.

**[Documentation](https://gather.daredevilbear.dev/gather/)** ·
[Architecture](https://gather.daredevilbear.dev/gather/architecture/) ·
[Install](INSTALL.md) · [Release history](CHANGELOG.md) ·
[Migrate from Homepage](https://gather.daredevilbear.dev/gather/migration/) ·
[Troubleshooting](https://gather.daredevilbear.dev/gather/troubleshooting/)

## What Gather includes

- An application bar with search, tabs, account controls, and an inbox.
- Visual editors for appearance, layouts, services, bookmarks, Home widgets,
  custom styles, and configuration backup/restore.
- Named users and roles, account preferences, and personal dashboards with
  view-only sharing for signed-in Gather users.
- Encrypted integration variables and protected system configuration with
  supervised authentication rollback.
- An optional notification companion for account-scoped read/dismiss state,
  Web Push, and installed-app badges.
- Homepage-compatible integrations plus Gather additions, including vCenter,
  Bitcoin Node, Bitaxe, NerdAxe, Wazuh, and Velociraptor.

## Install 1.1.10

Gather 1.1.10 uses three independently deployable images, all built from the same
source revision for `linux/amd64` and `linux/arm64`:

| Image                                            | Purpose                                            | Release tag |
| ------------------------------------------------ | -------------------------------------------------- | ----------- |
| `ghcr.io/daredevilbear/gather`                   | Dashboard                                          | `1.1.10`     |
| `ghcr.io/daredevilbear/gather-notifications`     | Optional inbox and Web Push companion              | `1.1.10`     |
| `ghcr.io/daredevilbear/gather-system-controller` | Optional recovery controller with Docker authority | `1.1.10`     |

Follow [INSTALL.md](INSTALL.md) for a complete dashboard example with persistent
configuration, authentication, and HTTPS proxy requirements. Enable the optional
components only after reviewing their separate configuration and permissions.
Use the immutable image digests recorded in the release notes for repeatable
installs. `latest` follows `main`; `dev` follows development on `dev`.

The [encrypted quickstart](https://gather.daredevilbear.dev/gather/setup/) sets up
the full stack with separate local accounts or OIDC and initializes the first
administrator. Download badges show cumulative GHCR pulls across tags and
architectures, including automated pulls.

## Upgrade

- Record the running image digests and take a consistent backup of configuration,
  SQLite state, notification data, and matching keys. Upgrade the dashboard and
  enabled companions together. Existing 1.1.x installations can upgrade in
  place and keep their persistent state.
- Check HTTPS integrations against their certificate hostnames. For a private CA,
  mount the trusted PEM bundle read-only and set `NODE_EXTRA_CA_CERTS` to its path
  in the app container. TrueNAS v2 requires verified HTTPS.
- After upgrading, verify a fresh sign-in, dashboard and widget access, and
  notification delivery.

Follow the [upgrade and backup instructions](INSTALL.md#upgrades-source-builds-and-backups)
for the complete procedure. See [CHANGELOG.md](CHANGELOG.md) for release history
and immutable image digests.

## Documentation and support

The [Gather docs](https://gather.daredevilbear.dev/gather/) cover setup, editing,
integrations, administration, and recovery. Compare the docs version with your
installed image. The maintained source is in [gather-docs](https://github.com/daredevilbear/gather-docs).
The inherited Homepage docs are archived under the Gather `v1.1.8` tag.
[Docs snapshot](https://github.com/daredevilbear/gather/tree/v1.1.8/docs) · [MkDocs configuration](https://github.com/daredevilbear/gather/blob/v1.1.8/mkdocs.yml)

Report bugs and feature requests in [Gather Issues](https://github.com/daredevilbear/gather/issues).
For confidential reports, see [SECURITY.md](SECURITY.md).

## Development

Use Node.js 22.13 or newer and pnpm 11.19.0:

```sh
pnpm install --frozen-lockfile
pnpm dev:preview
```

Open [the settings preview](http://127.0.0.1:3022/preview/settings). It uses isolated
sample data and refreshes as source changes. See
[Local interface preview](https://gather.daredevilbear.dev/gather/local-preview/)
for its limits. OIDC sign-in, service connections, and device push need separate
integration checks. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for CI commands.

Development targets `dev`. Releases merge `dev` into `main` and use annotated
`vMAJOR.MINOR.PATCH` tags. CI publishes containers after validation; it never
changes deployment infrastructure. See [RELEASING.md](RELEASING.md).

## License and upstream

Gather retains Homepage's [GPL-3.0 license](LICENSE), contributor history, and
upstream notices. The initial baseline is Homepage v2.4.0, independent of Gather's
1.0.0 release version. See [NOTICE](NOTICE) and the preserved
[archived upstream README](https://github.com/daredevilbear/gather/blob/v1.1.8/README.upstream.md). Dependencies retain their own licenses.

## Configuration migration

If you still use legacy `HOMEPAGE_*` configuration or an old OIDC callback,
follow the [configuration migration procedure](INSTALL.md#configuration-migration)
before upgrading.
