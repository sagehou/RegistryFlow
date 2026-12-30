[简体中文](clients.md) · [English](clients.en.md)

# Client setup

Open the proxy homepage, select a registry, enter an image path and choose a client. Copy the example generated from the current protocol, hostname and port. In the admin console, check the proxy address in the registry editor first.

Replace the shared HTTPS endpoint reg.example.com with your own host, including any nonstandard port. localhost refers to the client machine.

## Docker

Pull directly without changing Docker settings. Image names omit the scheme. On the dedicated host reg-ghcr.example.com, omit the ghcr.io/ prefix.

```sh
docker pull reg.example.com/library/hello-world:latest
docker pull reg.example.com/ghcr.io/oras-project/oras:latest
docker pull reg-ghcr.example.com/oras-project/oras:latest
```

### Docker Hub

To keep Docker Hub image names unchanged, merge this setting into /etc/docker/daemon.json on Linux or Settings → Docker Engine in Docker Desktop. Preserve other settings. This option applies only to Docker Hub.

```json
{
  "registry-mirrors": ["https://reg.example.com"]
}
```

On Linux, run the commands below. Restarting Docker can interrupt containers. In Docker Desktop, select Apply & Restart and run the last two commands.

```sh
sudo dockerd --validate --config-file=/etc/docker/daemon.json
sudo systemctl restart docker
docker info
docker pull hello-world:latest
```

## Docker Compose

Replace an existing service’s image or save this as compose.yaml and run `docker compose pull`.

```yaml
services:
  app:
    image: reg.example.com/ghcr.io/oras-project/oras:latest
```

## containerd

Save this as /etc/containerd/certs.d/ghcr.io/hosts.toml. For CRI, make sure config_path points to /etc/containerd/certs.d. Restart containerd after editing config.toml.

```toml
server = "https://ghcr.io"

[host."https://reg.example.com"]
  capabilities = ["pull", "resolve"]
```

```sh
sudo ctr images pull --hosts-dir /etc/containerd/certs.d ghcr.io/oras-project/oras:latest
```

## K3s

Merge this into /etc/rancher/k3s/registries.yaml on each pulling node, then restart k3s or k3s-agent as appropriate. Both containerd and K3s pass the source registry as ns, so the shared endpoint needs no registry path.

```yaml
mirrors:
  "docker.io":
    endpoint:
      - "https://reg.example.com"
  "ghcr.io":
    endpoint:
      - "https://reg.example.com"
```

```sh
sudo k3s crictl pull ghcr.io/oras-project/oras:latest
```

## Podman

Pull directly or save this as /etc/containers/registries.conf.d/registryflow-ghcr.io.conf to retain the original image name.

```toml
[[registry]]
prefix = "ghcr.io"
location = "ghcr.io"

[[registry.mirror]]
location = "reg.example.com/ghcr.io"
```

```sh
podman pull ghcr.io/oras-project/oras:latest
```

## nerdctl · Skopeo

```sh
nerdctl pull reg.example.com/ghcr.io/oras-project/oras:latest
skopeo inspect docker://reg.example.com/ghcr.io/oras-project/oras:latest
```

## Git · curl · wget

```sh
git clone https://reg.example.com/github.com/octocat/Hello-World.git
curl -fL https://reg.example.com/raw.githubusercontent.com/octocat/Hello-World/master/README
wget -O README.txt https://reg.example.com/raw.githubusercontent.com/octocat/Hello-World/master/README
```

## Verification

Clients may fall back to the upstream registry. Run `docker compose logs -f registryflow` on the server while pulling and look for matching /v2/ requests.

[Docker](https://docs.docker.com/docker-hub/image-library/mirror/) · [containerd](https://github.com/containerd/containerd/blob/main/docs/hosts.md) · [K3s](https://docs.k3s.io/installation/private-registry) · [Podman](https://github.com/containers/image/blob/main/docs/containers-registries.conf.5.md)
