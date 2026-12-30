[简体中文](config.md) · [English](config.en.md)

# Configuration

The default file is [config.toml](../config.toml). With the console enabled, edit `runtime-config/config.toml`. Use `GET /api/modules` to check active modules.

## Registries and hosts

List each shared hostname once in sharedHosts. A dedicated hostname belongs to one registry and cannot also be shared. Keep DNS, certificates and reverse proxy rules in sync.

| Pull path | Upstream |
|---|---|
| reg.example.com/library/alpine:latest | Docker Hub |
| reg.example.com/ghcr.io/org/app:latest | GHCR |
| reg-ghcr.example.com/org/app:latest | GHCR |

Set enabled to false for a registry to disable its dedicated endpoint, shared paths and offline downloads. These switches default to true.

| Setting | Function |
|---|---|
| modules.registry | Image pulls and token requests |
| modules.github | GitHub files, archives and API |
| modules.git | Read-only Git access |
| modules.huggingface | Model and LFS downloads |
| modules.offline | Single and batch image archives |
| modules.search | Docker Hub search and tags |
| server.enableFrontend | Proxy homepage |
| tokenCache.enabled | In-memory caching |

Git accepts `/github.com/`, `/https://github.com/` and `/https:/github.com/`. File downloads and Git access can be disabled independently.

## Rate limits

Each IPv4 address or IPv6 /64 has a token bucket. requestLimit sets capacity and periodHours sets the time to refill an empty bucket. Defaults allow a burst of 5,000 requests and restore one token every 2.16 seconds. Empty buckets return 429. The least recently used entry is evicted at 10,000 sources.

## Reloading

Editors that replace individual files can leave a single-file mount pointing at old content. For proxy-only deployments, copy config.toml into a dedicated directory, set `REGISTRYFLOW_CONFIG=./runtime-config` in .env and recreate the container. The console already uses a directory mount.

The service watches for changes and checks again every ten seconds. Invalid updates leave the last valid configuration active. Repair the file before restarting. Changes to server.host, server.port or server.enableH2C require a restart.

## Migration

Files without schema or with schema 1 still accept legacy routes and environment overrides. Move auto hosts to sharedHosts and dedicated hosts to each registry’s hosts. List every required registry and copy overrides into the file. Remove routes and set `schema = 2`. Check config/effective through the admin API and restore any masked proxy value before using the exported file.

## Source allowlist and DDNS

In the console, open 访问策略 → 来源地址. Enter one IP, CIDR or fully qualified hostname per line. Save to view resolved addresses. Replace the example networks and hostname below with your own.

```toml
[security]
allowOnly = true
whiteList = ["home.example.com", "192.0.2.0/24", "2001:db8:1234::/64"]
blackList = ["192.0.2.10"]
```

- With the default `allowOnly = false`, allowlisted clients bypass rate limits. Enabling it requires at least one entry and returns 403 to other sources. IP and CIDR deny rules take priority.
- Use up to 16 distinct hostnames without schemes, ports, paths or wildcards. RegistryFlow resolves A and AAAA records asynchronously on startup and rule changes, then once per minute. New results replace old addresses. Failed lookups grant no access for that name. DNS caching can delay updates.
- Use a DDNS name you control pointing to your actual egress IP. Devices sharing that address have the same access. DNS records match individual addresses. Use CIDR for an IPv6 prefix.
- The policy covers the homepage, downloads, registries and proxy APIs. Local container health checks remain available. The admin port uses separate authentication. Restrict its hostname in Traefik.
- Behind a proxy, configure the [trusted peer](deploy.en.md) before enabling allow-only mode. Do not allowlist the proxy container or its entire Docker subnet.
