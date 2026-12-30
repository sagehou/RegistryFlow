[简体中文](admin.md) · [English](admin.en.md)

# Admin console

Run these commands from the project root on a standard Linux Docker Engine installation. Back up your active configuration first.

## First launch

The container runs as UID/GID 65532. These commands create the configuration and random password only if missing. If your active configuration is elsewhere, substitute its path for the source file below.

```sh
set -eu
mkdir -p secrets
chmod 700 secrets
sudo install -d -o 65532 -g 65532 -m 700 runtime-config
if ! sudo test -e runtime-config/config.toml; then
  sudo install -o 65532 -g 65532 -m 600 config.toml runtime-config/config.toml
fi
if ! sudo test -e secrets/admin-password; then
  (umask 077 && openssl rand -hex 32 > secrets/admin-password)
  sudo chown 65532:65532 secrets/admin-password
fi
docker compose -f compose.yaml -f compose.admin.yaml up -d --pull always
sudo cat secrets/admin-password
```

Open the [admin console](http://127.0.0.1:5501/) and sign in as `admin` with the displayed password. For a remote host, replace the SSH destination below and keep the tunnel open on your computer.

```sh
ssh -N -L 5501:127.0.0.1:5501 -L 5500:127.0.0.1:5500 user@server
```

## Everyday tasks

- **Registries** — Enter hostnames without schemes or ports. Assign each dedicated hostname to one registry. Test the pull path shown after saving.
- **Configuration** — Validate before saving. Form edits reformat TOML and remove comments. Edit legacy files directly as TOML.
- **History** — Inspect a snapshot before restoring it. The last ten replaced configurations live in `runtime-config/history/`. Restrict access to backups because snapshots may contain upstream credentials.
- **Overview** — The chart starts sampling when opened. Process totals reset on restart.

## Runtime settings

With the console enabled, the active file defaults to `runtime-config/config.toml`. The root `config.toml` is only the initial template. Avoid simultaneous edits in the console and on disk.

| .env | Default | Purpose |
|---|---|---|
| ADMIN_PORT | 5501 | Local console port |
| ADMIN_MODE | managed | Set to readonly for read-only access |
| ADMIN_CONFIG_READ_ONLY | false | Set to true with readonly mode |
| ADMIN_CONFIG_DIR | ./runtime-config | Configuration and history directory |
| ADMIN_SECRET_FILE | ./secrets/admin-password | Single-line password file, 24–256 bytes |
| ADMIN_SECURE_COOKIE | false | Set to true for HTTPS |

Passwords are read from the file at startup. After replacing it, run `up -d --force-recreate` with the same Compose files. Sessions expire after eight hours or a restart.

[Deployment and Traefik](deploy.en.md) · [Configuration](config.en.md) · [API](api.en.md)
