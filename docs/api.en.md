[简体中文](api.md) · [English](api.en.md)

# Admin API

The default base URL is `http://127.0.0.1:5501/api/v1`. Sign in with a form and retain the session cookie. This Bash example reads service status without changing configuration.

```bash
(
set -eu
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base=http://127.0.0.1:5501/api/v1
sudo cat secrets/admin-password > "$tmp/password"
curl -fsS -c "$tmp/cookies" -d username=admin --data-urlencode password@<(printf %s "$(cat "$tmp/password")") "$base/login" >/dev/null
curl -fsS -b "$tmp/cookies" "$base/status"
curl -fsS -b "$tmp/cookies" -H 'X-RegistryFlow-Admin: 1' -X POST "$base/logout"
)
```

Except for login, all mutations require `X-RegistryFlow-Admin: 1`. Submit a complete TOML document with `Content-Type: application/toml`, up to 1 MiB.

| Endpoint | Purpose |
|---|---|
| POST /login | Fields username and password. Without 2FA returns 303. With TOTP enabled, valid password alone returns 401 `totp_required` and a temporary `rf_preauth` cookie; resubmit with `otp` (6 digits) to get the session and 303 |
| POST /logout | End the session |
| GET /totp | Query whether 2FA is enabled (`{"enabled": true/false}`) |
| POST /totp/enroll | Authenticated session call to begin enrollment; returns `secret` and `uri` |
| POST /totp/activate | Submit `code` (current 6-digit code) to enable TOTP |
| POST /totp/disable | Submit current `password` and current `code` to disable TOTP |
| GET /status | Version, mode and disk sync status |
| GET /metrics | Request, traffic and process metrics |
| GET /config | Active source and ETag |
| GET /config/effective | Effective v2 configuration including defaults |
| POST /config/validate | Validate without writing |
| PUT /config | Save and apply |
| GET /history | Ten most recent snapshots |
| GET /history/{id} | Read a snapshot |
| POST /history/{id}/rollback | Restore a snapshot |

For saves and rollbacks, send the ETag from GET /config unchanged in If-Match. Missing or stale tags return 428 or 412. For 409, check for disk changes or settings requiring a restart. A 422 response indicates invalid configuration.

A nonempty access.proxy appears as `__REGISTRYFLOW_KEEP_PROXY__`. Submit the placeholder to retain the value or an empty string to clear it. Rollback restores the credentials stored in the snapshot.

`rf_preauth` is scoped to `/api/v1/login`, expires after 5 minutes, and allows at most 5 wrong `otp` attempts; it grants no access to other endpoints. Successful logins persist the matched time step so a code cannot be replayed.

Failed logins allow ten attempts per source and recover one attempt every three seconds. The global bucket holds 100 and recovers ten per second. Excess failed attempts return 429. Valid credentials still work.
