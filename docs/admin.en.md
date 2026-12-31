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

Open the [admin console](http://127.0.0.1:5501/) and sign in as `admin` with the displayed password. Two-factor authentication is optional and can be enabled under **Settings → Two-factor authentication (TOTP)**. For a remote host, replace the SSH destination below and keep the tunnel open on your computer.

```sh
ssh -N -L 5501:127.0.0.1:5501 -L 5500:127.0.0.1:5500 user@server
```

## Everyday tasks

- **Registries** — Enter hostnames without schemes or ports. Assign each dedicated hostname to one registry. Test the pull path shown after saving.
- **Configuration** — Validate before saving. Form edits reformat TOML and remove comments. Edit legacy files directly as TOML.
- **History** — Inspect a snapshot before restoring it. The last ten replaced configurations live in `runtime-config/history/`. Restrict access to backups because snapshots may contain upstream credentials.
- **Overview** — The chart starts sampling when opened. Process totals reset on restart.
- **Two-factor authentication (TOTP)** — Open **Settings → Two-factor authentication (TOTP)** and click **开启两步验证** (Enable 2FA). Scan the QR code with any RFC 6238 authenticator (Google Authenticator, 1Password, Bitwarden, etc.) and confirm with the current 6-digit code. If scanning is unavailable, expand the manual-key section to copy the Base32 secret or `otpauth://` URI. After enabling it, signing in requires the password first and then a 6-digit code.

## Two-factor authentication and recovery

- The authenticator secret lives in `runtime-config/admin-totp.json` (mode `0600`) next to the configuration, or at `ADMIN_TOTP_FILE` when set. It is stored outside `config.toml`, so config edits, hot reloads, and rollbacks never change 2FA state.
- The server refuses to start if the TOTP file has group/world permissions. A code cannot be reused after a successful login, and pre-authentication grants expire after 5 minutes or 5 wrong attempts.
- Disabling 2FA from the console requires both the current admin password and the current 6-digit code. Other active sessions are revoked when it is disabled.
- **Lost authenticator recovery**: stop the container, delete `runtime-config/admin-totp.json` on the host (or the custom `ADMIN_TOTP_FILE` path inside a mounted location), then run `docker compose -f compose.yaml -f compose.admin.yaml up -d --force-recreate` to restore password-only login.

## Runtime settings

> Upgrade note: The console now mounts the host configuration directory at `/config` in the container (`CONFIG_PATH=/config/config.toml`) so history snapshots and `admin-totp.json` live in the same persistent host directory. Upgrading from an older single-file `/config.toml` mount keeps your existing `runtime-config/config.toml` and `runtime-config/history/` on the host unchanged. Keep `ADMIN_CONFIG_READ_ONLY` set to `false` when using TOTP.
With the console enabled, the active file defaults to `runtime-config/config.toml`. The root `config.toml` is only the initial template. Avoid simultaneous edits in the console and on disk.

| .env | Default | Purpose |
|---|---|---|
| ADMIN_PORT | 5501 | Local console port |
| ADMIN_MODE | managed | Set to readonly for read-only access |
| ADMIN_CONFIG_READ_ONLY | false | Set to true with readonly mode |
| ADMIN_CONFIG_DIR | ./runtime-config | Configuration and history directory |
| ADMIN_SECRET_FILE | ./secrets/admin-password | Single-line password file, 24–256 bytes |
| ADMIN_SECURE_COOKIE | false | Set to true for HTTPS |
| ADMIN_TOTP_FILE | `admin-totp.json` next to config | Authenticator secret file path, must be mode 0600 |

Passwords are read from the file at startup. After replacing it, run `up -d --force-recreate` with the same Compose files. Sessions expire after eight hours or a restart.

[Deployment and Traefik](deploy.en.md) · [Configuration](config.en.md) · [API](api.en.md)
