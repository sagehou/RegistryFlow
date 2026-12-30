# RegistryFlow

[![Verify RegistryFlow](https://github.com/sagehou/RegistryFlow/actions/workflows/test.yml/badge.svg)](https://github.com/sagehou/RegistryFlow/actions/workflows/test.yml)

一个 Go 进程提供多镜像仓库流式代理、GitHub 文件下载、Git 只读拉取、Hugging Face 下载、镜像搜索和离线打包。内嵌 Vue 界面。无需 Docker Socket、数据库或镜像层磁盘缓存。

基于 [sky22333/hubproxy](https://github.com/sky22333/hubproxy/tree/77ece220eed26a2be12b03cf5f46173156ac55fb) 开发，保留 MIT 许可、原始版权和 Go 模块名称。新增独立域名路由、模块开关和端到端测试。

## 管理 API

默认关闭。可用 [管理端部署指南](docs/admin.md) 启用独立端口、管理员认证、只读校验、带版本检查的配置更新、最近十份历史与回滚。[compose.admin.yaml](compose.admin.yaml) 将管理端口映射到宿主机 127.0.0.1:5501，业务配置仍使用同一个 config.toml。浏览器访问该端口即可登录管理后台。

## 预编译镜像

[ghcr.io/sagehou/registryflow](https://github.com/users/sagehou/packages/container/package/registryflow) 提供 Linux AMD64 和 ARM64。部署只需 compose.yaml 和 config.toml。默认使用 latest，更新时执行 `docker compose pull && docker compose up -d`。可在 .env 中设置 REGISTRYFLOW_IMAGE 为带完整 sha-提交号的镜像引用或固定摘要。

main 推送后，Actions 先运行源码测试和代理拉取测试，再发布 sha-<完整提交号> 候选镜像。两种原生架构均通过 Compose 拉取、启动与版本检查后才将 latest 指向该摘要。PR 只测试，不发布。

## 本机启动

```sh
git clone https://github.com/sagehou/RegistryFlow.git
cd RegistryFlow
docker compose pull
docker compose up -d
curl -fsS http://127.0.0.1:5500/ready
```

打开 http://127.0.0.1:5500/ 。默认仅绑定本机，Compose 直接拉取 GHCR 预编译镜像，自动选择 Linux AMD64 或 ARM64。可将 .env.example 复制为 .env 修改宿主机端口。

```sh
docker pull 127.0.0.1:5500/library/hello-world:latest
docker pull 127.0.0.1:5500/ghcr.io/oras-project/oras:latest
docker pull 127.0.0.1:5500/registry.k8s.io/pause:3.10
git clone http://127.0.0.1:5500/github.com/octocat/Hello-World.git
git -C Hello-World pull --ff-only
curl -fL http://127.0.0.1:5500/https://raw.githubusercontent.com/octocat/Hello-World/master/README
```

## 模块与配置

编辑 config.toml 后服务会热加载。建议使用下方目录挂载方式，避免编辑器替换文件后容器继续读取旧文件。文件须能由容器 UID 65532 读取。以下开关默认开启，设为 false 可关闭。GET /api/modules 返回模块生效状态。

| 配置 | 服务 |
| --- | --- |
| modules.registry | Registry v2 拉取和 token 接口 |
| modules.github | GitHub Releases、Raw、Archive、Gist、API、脚本内链接改写 |
| modules.git | 公开 GitHub 仓库的 clone、fetch、pull，禁止 push |
| modules.huggingface | Hugging Face 模型和 LFS 下载 |
| modules.offline | 单个和批量镜像 tar 流式下载 |
| modules.search | Docker Hub 搜索及标签 |
| server.enableFrontend | Vue 网页，关闭不影响 API |
| tokenCache.enabled | 上游内存缓存 |

独立开关按服务隔离。例如关闭 registry 不会停掉独立的离线打包功能。单个仓库只需设置 enabled=false，保留 hosts。该仓库的固定入口、共享路径、ns、令牌与离线打包将被拒绝。Docker Hub 为 auto 默认源。内存缓存按 TTL 过期，未设全局字节上限。

## 多域名与 Traefik

同域名示例见 [config.toml](config.toml)。把共享域名只写一次，放在顶层 sharedHosts 中。仓库自己的 hosts 仅用于独占域名，可省略或设为空数组。一个域名不能同时是共享入口和固定入口，多个仓库也不能独占同一个域名。示例中的域名请自行替换。

| 请求 | 上游 |
| --- | --- |
| `reg.example.com/library/alpine:latest` | Docker Hub |
| `reg.example.com/ghcr.io/oras-project/oras:latest` | GHCR |
| `reg.example.com/registry.k8s.io/pause:3.10` | Kubernetes |
| `reg-ghcr.example.com/oras-project/oras:latest` | GHCR 独占入口 |

containerd 可通过 ns 选择源。路径首段包含点或端口时按仓库名处理，路径、ns、固定入口必须一致。冲突返回 400，未知域名返回 404（/ready 除外）。省略仓库前缀且没有 ns 时，共享入口只选 Docker Hub。不能靠镜像名猜测来源。Docker 的 registry-mirrors 仅用于 Docker Hub，其他源请显式加前缀或单独设置客户端镜像映射。

将 config.toml 和 compose.traefik.yaml 的 example.com 域名同步替换为自己的域名，确保外部网络、DNS、websecure 入口和证书可用。默认服务允许匿名使用，请先配置来源限制与带宽策略。Git 推荐 /github.com/OWNER/REPO.git。部分客户端或反代会合并路径里的双斜杠，现兼容 /https://github.com/ 和 /https:/github.com/ 两种形式。不要向公共代理提交凭据。脚本中的下载地址可能被改写，运行前检查内容。

```sh
docker compose -f compose.yaml -f compose.traefik.yaml up -d --pull always
docker pull reg-ghcr.example.com/oras-project/oras:latest
docker compose -f compose.yaml -f compose.traefik.yaml down
```

## 热加载与旧配置迁移

默认仍支持单文件只读挂载，直接覆写原文件可以热加载。Vim、sed -i、Git 和部分配置管理工具会替换 inode。推荐改用专用目录挂载，避免把项目目录及 .env 暴露给容器。在项目根目录执行一次以下命令（已有配置目录请勿覆盖）。

```sh
mkdir -p runtime-config
cp -n config.toml runtime-config/config.toml
REGISTRYFLOW_CONFIG=./runtime-config docker compose up -d --force-recreate
```

随后在 .env 中将 REGISTRYFLOW_CONFIG 设置为 ./runtime-config，今后只编辑 runtime-config/config.toml。CONFIG_PATH 支持文件或包含 config.toml 的目录。使用目录挂载时，先在同目录写完临时文件再 rename。Kubernetes 请挂载整个 ConfigMap 卷，避免 subPath。

- 监听配置所在目录，变更防抖 250 ms，另每 10 秒核对文件。可执行 `docker compose kill -s SIGHUP registryflow`。配置内容没变时不重建运行时。
- 路由、模块、上游、访问策略、配额、缓存 TTL 和代理客户端随快照切换。旧请求继续使用旧快照，新请求使用新版。变更会清空本进程新请求的缓存。独立请求组成的同一次拉取可能跨版本。
- server.host、port、enableH2C 变更需要重启，涉及它们的整次更新会拒绝。配置错误保留上一有效版本，查看 `docker compose logs registryflow`。首次启动无有效配置则退出。本阶段不写回文件，重启前请修复无效文件。
- 无 schema 或 schema=1 时，兼容原有 [routes]、内置仓库和旧环境变量覆盖。迁移时将 auto 的键移入 sharedHosts，把固定域名移入对应仓库 hosts，显式列出 docker.io 和所有要启用的仓库，并将原业务环境变量的值写入文件后再设 schema=2。新格式拒绝 [routes]，不再应用旧业务环境变量。CONFIG_PATH 与 Compose 部署参数继续生效。未声明的仓库不可用。
- 域名变更还需要外部 DNS、TLS、Traefik 覆盖这些域名。刷新网页可立即查看生效模块，也可请求 /api/modules。

## 源码构建和测试

```sh
(cd web && npm ci && npm run build)
(cd src && go test ./... && CGO_ENABLED=0 go build -o ../registryflow .)
./registryflow
```

使用 Node.js 24、Go 1.26。先构建前端生成 src/dist。Actions 还会构建容器并拉取真实镜像。packaging 目录提供 nFPM 模板，未发布系统安装包。

## 运行维护

- [Traefik 双域名管理后台](docs/admin.md#traefik-v3) 使用独立网络，两个路由分别绑定业务与管理服务。
- rateLimit 是令牌桶。IPv4 按地址、IPv6 按 /64，共享同一来源的各代理路由配额。requestLimit 同时是初始容量和突发上限，periodHours 是从空桶匀速补满所需小时数。默认 5000 / 3 小时约每 2.16 秒恢复一个令牌。用尽立即返回 HTTP 429。最多保留 10000 个来源，满时淘汰最近最少使用的条目。重启后计数重置。
- 镜像每 30 秒运行 /registryflow -healthcheck，直连 127.0.0.1:5000/ready，检查服务标识和就绪状态。修改监听地址或端口时，设置容器环境变量 HEALTH_ADDR 为相应的 host:port。连续三次失败标记 unhealthy，Docker 的 unless-stopped 不会仅因不健康而自动重启。Compose 日志轮转为 10 MiB × 3。
