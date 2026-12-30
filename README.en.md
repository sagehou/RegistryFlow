[简体中文](README.md) · [English](README.en.md)

# RegistryFlow

RegistryFlow proxies container image pulls, GitHub downloads, read-only Git operations and Hugging Face downloads in one container. It streams data without a database or an on-disk image cache.

[Client setup](docs/clients.en.md) · [Deployment](docs/deploy.en.md) · [Admin console](docs/admin.en.md) · [Configuration](docs/config.en.md) · [API](docs/api.en.md)

## Quick start

On a Linux AMD64 or ARM64 host with Docker and Compose installed, run the following commands. Compose pulls the prebuilt image for your architecture.

```sh
git clone https://github.com/sagehou/RegistryFlow.git
cd RegistryFlow
docker compose up -d --pull always
curl -fsS http://127.0.0.1:5500/ready
```

Open the [proxy homepage](http://127.0.0.1:5500/). The default setup only accepts local connections. [Enable the admin console](docs/admin.en.md) separately.

## Examples

One endpoint serves multiple registries. Omit the registry prefix to use Docker Hub.

```sh
docker pull 127.0.0.1:5500/library/hello-world:latest
docker pull 127.0.0.1:5500/ghcr.io/oras-project/oras:latest
docker pull 127.0.0.1:5500/registry.k8s.io/pause:3.10
```

Git supports clone, fetch and pull for public repositories. The short path below avoids double slashes that clients or reverse proxies may collapse.

```sh
git clone http://127.0.0.1:5500/github.com/octocat/Hello-World.git
git -C Hello-World fetch origin
curl -fL http://127.0.0.1:5500/raw.githubusercontent.com/octocat/Hello-World/master/README
```

Use the console to edit registry endpoints, manage modules, validate configuration and restore previous versions. Configure HTTPS and access restrictions before exposing the service.

## License

Based on [HubProxy](https://github.com/sky22333/hubproxy/tree/77ece220eed26a2be12b03cf5f46173156ac55fb). Released under the [MIT License](LICENSE).
