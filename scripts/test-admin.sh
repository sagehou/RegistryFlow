#!/usr/bin/env bash
# Runs only against an isolated CI checkout and a prebuilt local image.
set -euo pipefail
: "${RUNNER_TEMP:?requires an ephemeral runner}"
: "${REGISTRYFLOW_IMAGE:?set the local test image}"
tmp=$(mktemp -d "$RUNNER_TEMP/registryflow.XXXXXXXX")
export ADMIN_CONFIG_DIR="$tmp/config" ADMIN_SECRET_FILE="$tmp/admin-password" ADMIN_MODE=managed
export ADMIN_CONFIG_READ_ONLY=false
compose() { docker compose -f compose.yaml -f compose.admin.yaml "$@"; }
trap 'compose down' EXIT
mkdir "$ADMIN_CONFIG_DIR"
cp config.toml "$ADMIN_CONFIG_DIR/"
umask 077
openssl rand -hex 32 > "$ADMIN_SECRET_FILE"
cp "$ADMIN_SECRET_FILE" "$tmp/password"
sudo chown 65532:65532 "$ADMIN_CONFIG_DIR" "$ADMIN_SECRET_FILE"
compose up --no-build --pull never -d
base=http://127.0.0.1:5501/api/v1
api() { curl -sS -b "$tmp/cookies" -H 'X-RegistryFlow-Admin: 1' "$@"; }
etag() { awk 'tolower($1)=="etag:" {gsub(/\r/,"",$2);print $2}' "$1"; }
curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:5500/ready
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/config")" = 401
test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5500/api/v1/config)" = 404
curl -fsS http://127.0.0.1:5501/ | grep -q RegistryFlow
login() {
  curl -fsS --retry 8 --retry-connrefused -c "$tmp/cookies" -d username=admin --data-urlencode password@<(printf %s "$(cat "$tmp/password")") "$base/login" >/dev/null
  api -f "$base/status" >/dev/null
}
login
api -f "$base/status" | jq -e '.managed and .diskMatches'
api -f -D "$tmp/headers" "$base/config" > "$tmp/before"
cmp config.toml "$tmp/before"
tag=$(etag "$tmp/headers")
sed 's/^search = true/search = false/' "$tmp/before" > "$tmp/after"
put() {
  api -X PUT -H 'Content-Type: application/toml' -H "If-Match: $tag" --data-binary "@$tmp/after" "$@" "$base/config"
}
put -f | jq -e '.changed'
test "$(put -o /dev/null -w '%{http_code}')" = 412
curl -fsS http://127.0.0.1:5500/api/modules | jq -e '.search == false'
compose restart registryflow
login
api -f --retry 8 --retry-connrefused -D "$tmp/headers" "$base/config" | cmp - "$tmp/after"
id=$(api -f "$base/history" | jq -er '.[0].id')
api -f -X POST -H "If-Match: $(etag "$tmp/headers")" "$base/history/$id/rollback" | jq -e '.changed'
api -f "$base/config" | cmp - "$tmp/before"
curl -fsS http://127.0.0.1:5500/api/modules | jq -e '.search == true'
api -f "$base/history" | jq -e 'length == 2 and .[0].source == "rollback"'
