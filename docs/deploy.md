[简体中文](deploy.md) · [English](deploy.en.md)

# Docker Compose 部署

使用 Linux AMD64 或 ARM64、Docker Engine 和 Compose。Traefik 双域名示例要求 Compose 2.24.4 或更高版本。

```sh
git clone https://github.com/sagehou/RegistryFlow.git
cd RegistryFlow
cp -n .env.example .env
```

已有部署请进入原项目目录，保留现有 .env、密码和配置目录。

## 选择部署方式

| 场景 | Compose 文件，按顺序加载 |
|---|---|
| 本机代理 | compose.yaml |
| 本机代理与后台 | compose.yaml + compose.admin.yaml |
| Traefik 仅代理业务 | compose.yaml + compose.traefik.yaml |
| Traefik 代理业务与后台 | compose.yaml + compose.admin.yaml + compose.traefik-admin.yaml |

本机代理执行 `docker compose up -d --pull always`。需要后台时按[后台指南](admin.md)初始化。只反代业务时，先将 [Traefik 模板](../compose.traefik.yaml) 和配置中的示例域名替换成实际域名，设置 TRAEFIK_NETWORK 后执行以下命令。

```sh
docker compose -f compose.yaml -f compose.traefik.yaml up -d --pull always
```

## Traefik v3

以下示例使用 Docker provider、websecure 入口和已有的 TLS 证书。将两个域名解析到 Traefik。先在代理或防火墙上限制管理端访问。

1. 按[后台指南](admin.md)完成初始化。在后台的镜像仓库页将 `reg.example.com` 替换为业务域名，保留 localhost 和 127.0.0.1。管理域名无需写入 sharedHosts。
2. 为 Traefik 与 RegistryFlow 创建专用网络。示例网段不得与现有网络冲突。

```sh
docker network create --subnet 172.30.214.0/28 registryflow-edge
```

3. 在 Traefik 自身 Compose 文件中保留现有网络，并在服务和顶层 networks 中加入以下网络。重新部署 Traefik。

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

4. 在 RegistryFlow 的 .env 设置以下变量。TRAEFIK_IP 填写上一步的 Traefik 容器地址。

```dotenv
REGISTRYFLOW_EDGE=registryflow-edge
TRAEFIK_IP=172.30.214.2
REGISTRY_HOST=reg.example.com
ADMIN_HOST=reg-admin.example.com
```

5. 启动并验证。将示例域名替换为实际值。

```sh
export COMPOSE_FILE=compose.yaml:compose.admin.yaml:compose.traefik-admin.yaml
docker compose config --quiet
docker compose up -d --pull always
docker compose ps
curl -fsS https://reg.example.com/ready
docker pull reg.example.com/ghcr.io/oras-project/oras:latest
```

访问 `https://reg-admin.example.com` 登录。[双域名模板](../compose.traefik-admin.yaml) 将业务路由显式绑定到 5000，管理路由绑定到 5001，启用安全 Cookie 并取消宿主机端口映射。不要再叠加 compose.traefik.yaml。管理端只信任指定代理追加的最后一个转发地址。

## 更新与恢复

使用原来的 Compose 文件组合。新终端需重新设置 COMPOSE_FILE，或在 .env 中保存对应值。升级前备份 .env、配置目录和密码文件。

```sh
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail 80 registryflow
```

REGISTRYFLOW_IMAGE 默认使用 `ghcr.io/sagehou/registryflow:latest`。回退程序时，将其改为上一版的完整镜像引用，再执行更新命令。配置回滚在后台的变更历史中完成。

| 现象 | 检查项 |
|---|---|
| 域名返回 404 | 先查 Traefik 访问日志的 RouterName 和两条路由的 service，再查启动日志里的域名。/ready 不验证域名，另测 /v2/。 |
| 保存失败 | 检查 UID 65532 对配置目录的写权限，以及磁盘文件是否已变更。 |
| unhealthy | 运行 `docker compose exec registryflow /registryflow -healthcheck`。自定义监听端口时同步设置容器环境变量 HEALTH_ADDR，默认 127.0.0.1:5000。 |

健康检查每 30 秒运行一次，连续失败三次后标记 unhealthy。unless-stopped 不会仅因健康检查失败重启容器。日志轮转上限为 3 个文件，每个 10 MiB。

## 反代后的来源识别

业务端默认使用直连来源，不再默认信任私有网段。使用仓库内的 Compose 时，将 .env 的 TRAEFIK_IP 设为 Traefik 在专用网络上的固定 IP，然后用原文件组合执行 `docker compose up -d`。自定义 Compose 请将业务端的 TRUSTED_PROXY_IP 和管理端的 ADMIN_TRUSTED_PROXY_IP 均设为该 IP。只有对应的直接反代可提供转发地址。未设置时，反代后的用户按同一来源处理。先确认来源识别，再启用[白名单](config.md)。
