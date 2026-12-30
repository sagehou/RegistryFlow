[简体中文](clients.md) · [English](clients.en.md)

# 客户端配置

打开代理首页，点击仓库，输入镜像路径并选择工具。复制按钮会使用当前访问的协议、域名和端口。若在管理后台操作，请先在仓库编辑面板核对业务地址。

示例使用 HTTPS 共享入口 reg.example.com。换成实际域名，非标准端口也要保留。localhost 仅指客户端所在主机。

## Docker

直接拉取时不需要修改 Docker 配置。镜像名不带协议。若使用独立入口 reg-ghcr.example.com，省略 ghcr.io/ 前缀。

```sh
docker pull reg.example.com/library/hello-world:latest
docker pull reg.example.com/ghcr.io/oras-project/oras:latest
docker pull reg-ghcr.example.com/oras-project/oras:latest
```

### Docker Hub

要保留原来的 Docker Hub 镜像名，将以下字段合并到 Linux 的 /etc/docker/daemon.json 或 Docker Desktop 的 Settings → Docker Engine，保留其他配置。此选项只适用于 Docker Hub。

```json
{
  "registry-mirrors": ["https://reg.example.com"]
}
```

Linux 上执行以下命令。重启可能中断运行中的容器。Docker Desktop 使用 Apply & Restart，然后运行最后两条命令。

```sh
sudo dockerd --validate --config-file=/etc/docker/daemon.json
sudo systemctl restart docker
docker info
docker pull hello-world:latest
```

## Docker Compose

替换已有服务的 image，或保存为 compose.yaml 后运行 `docker compose pull`。

```yaml
services:
  app:
    image: reg.example.com/ghcr.io/oras-project/oras:latest
```

## containerd

将下面的内容保存到 /etc/containerd/certs.d/ghcr.io/hosts.toml。使用 CRI 时确认 config_path 已指向 /etc/containerd/certs.d。修改 config.toml 后重启 containerd。

```toml
server = "https://ghcr.io"

[host."https://reg.example.com"]
  capabilities = ["pull", "resolve"]
```

```sh
sudo ctr images pull --hosts-dir /etc/containerd/certs.d ghcr.io/oras-project/oras:latest
```

## K3s

在每个需要拉取镜像的节点上合并到 /etc/rancher/k3s/registries.yaml，然后按节点角色重启 k3s 或 k3s-agent。containerd 和 K3s 通过 ns 参数标识原始仓库，共享入口无需追加仓库路径。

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

直接使用代理地址，或将以下配置保存到 /etc/containers/registries.conf.d/registryflow-ghcr.io.conf，继续使用原镜像名。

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

## 验证

镜像源不可用时，客户端可能回退到上游。拉取时在服务器执行 `docker compose logs -f registryflow`，确认出现对应镜像的 /v2/ 请求。

[Docker](https://docs.docker.com/docker-hub/image-library/mirror/) · [containerd](https://github.com/containerd/containerd/blob/main/docs/hosts.md) · [K3s](https://docs.k3s.io/installation/private-registry) · [Podman](https://github.com/containers/image/blob/main/docs/containers-registries.conf.5.md)
