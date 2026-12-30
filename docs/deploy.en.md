[简体中文](deploy.md) · [English](deploy.en.md)

# Docker Compose deployment

Use Docker Engine and Compose on Linux AMD64 or ARM64. The dual-host Traefik setup requires Compose 2.24.4 or later.

```sh
git clone https://github.com/sagehou/RegistryFlow.git
cd RegistryFlow
cp -n .env.example .env
```

For an existing deployment, use its original directory and keep its .env, password and configuration directory.

## Choose a deployment

| Setup | Compose files in load order |
|---|---|
| Local proxy | compose.yaml |
| Local proxy and console | compose.yaml + compose.admin.yaml |
| Traefik proxy only | compose.yaml + compose.traefik.yaml |
| Traefik proxy and console | compose.yaml + compose.admin.yaml + compose.traefik-admin.yaml |

For local use, run `docker compose up -d --pull always`. To enable the console, follow the [console guide](admin.en.md). For a proxy-only Traefik deployment, replace the example domains in the [Traefik template](../compose.traefik.yaml) and active configuration, set TRAEFIK_NETWORK and run the following command.

```sh
docker compose -f compose.yaml -f compose.traefik.yaml up -d --pull always
```

## Traefik v3

This example uses the Docker provider, the websecure entry point and existing TLS certificates. Point both hostnames to Traefik. Restrict console access at the proxy or firewall first.

1. Complete the [console setup](admin.en.md). Under 镜像仓库, replace `reg.example.com` with your proxy hostname. Keep localhost and 127.0.0.1. Leave the admin hostname out of sharedHosts.
2. Create a network shared only by Traefik and RegistryFlow. Choose a subnet that does not overlap your existing networks.

```sh
docker network create --subnet 172.30.214.0/28 registryflow-edge
```

3. In Traefik’s Compose file, keep existing networks and add the following network to both the service and the top-level networks section. Redeploy Traefik.

```yaml
services:
  traefik:
    networks:
      registryflow-edge:
        ipv4_address: 172.30.214.2
networks:
  registryflow-edge:
    external: true
```

4. Set these variables in RegistryFlow’s .env. Use the Traefik container address from the previous step for TRAEFIK_IP.

```dotenv
REGISTRYFLOW_EDGE=registryflow-edge
TRAEFIK_IP=172.30.214.2
REGISTRY_HOST=reg.example.com
ADMIN_HOST=reg-admin.example.com
```

5. Start and verify the service. Substitute your own domains in the checks.

```sh
export COMPOSE_FILE=compose.yaml:compose.admin.yaml:compose.traefik-admin.yaml
docker compose config --quiet
docker compose up -d --pull always
docker compose ps
curl -fsS https://reg.example.com/ready
docker pull reg.example.com/ghcr.io/oras-project/oras:latest
```

Sign in at `https://reg-admin.example.com`. The [dual-host template](../compose.traefik-admin.yaml) explicitly directs proxy traffic to port 5000 and admin traffic to 5001, enables secure cookies and removes published host ports. Do not add compose.traefik.yaml. The console trusts only the final forwarded address appended by the specified proxy.

## Updates and recovery

Keep the same Compose file combination. Set COMPOSE_FILE again in new shells or save it in .env. Back up .env, configuration and password files before upgrading.

```sh
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail 80 registryflow
```

REGISTRYFLOW_IMAGE defaults to `ghcr.io/sagehou/registryflow:latest`. To roll back the application, set it to the previous image reference and repeat the update commands. Restore configuration separately from the console’s history page.

| Symptom | What to check |
|---|---|
| HTTP 404 | Check RouterName in Traefik access logs and both router-to-service bindings. Compare hostnames with startup logs. Test /v2/ because /ready skips host checks. |
| Save failed | Check directory write access for UID 65532 and look for external file changes. |
| unhealthy | Run `docker compose exec registryflow /registryflow -healthcheck`. Set the container variable HEALTH_ADDR if the listener differs from 127.0.0.1:5000. |

Health checks run every 30 seconds. Three consecutive failures mark the container unhealthy. The unless-stopped policy does not restart a container solely for failed health checks. Logs rotate across three 10 MiB files.

## Client addresses behind a proxy

The proxy listener uses the direct peer by default. Private networks are no longer trusted automatically. With the supplied Compose files, set TRAEFIK_IP in .env to Traefik’s fixed IP on the dedicated network and run `docker compose up -d` with your existing file combination. For custom deployments set both TRUSTED_PROXY_IP and ADMIN_TRUSTED_PROXY_IP to that IP. Only the matching direct proxy may forward client addresses. Without this setting, clients behind a proxy share one identity. Verify the client address before enabling the [allowlist](config.en.md).
