# RegistryFlow

[![Verify RegistryFlow](https://github.com/sagehou/RegistryFlow/actions/workflows/test.yml/badge.svg)](https://github.com/sagehou/RegistryFlow/actions/workflows/test.yml)

一个 Go 进程提供多镜像仓库流式代理、GitHub 文件下载、Git 只读拉取、Hugging Face 下载、镜像搜索和离线打包。内嵌 Vue 界面。无需 Docker Socket、数据库或镜像层磁盘缓存。

基于 [sky22333/hubproxy](https://github.com/sky22333/hubproxy/tree/77ece220eed26a2be12b03cf5f46173156ac55fb) 开发，保留 MIT 许可、原始版权和 Go 模块名称。新增独立域名路由、模块开关和端到端测试。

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
git clone http://127.0.0.1:5500/https://github.com/octocat/Hello-World.git
git -C Hello-World pull --ff-only
curl -fL http://127.0.0.1:5500/https://raw.githubusercontent.com/octocat/Hello-World/master/README
```

## 模块与配置

编辑根目录 config.toml 后执行 `docker compose up -d --force-recreate`。文件须能由容器 UID 65532 读取。以下开关默认开启，设为 false 可关闭。GET /api/modules 返回模块生效状态。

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

独立开关按服务隔离。例如关闭 registry 不会停掉独立的离线打包功能。GHCR 等非 Docker Hub 上游可在 registries 对应条目中设置 enabled=false，同时移除指向它的固定 routes 项，防止错误配置启动。Docker Hub 为 auto 默认源。内存缓存按 TTL 过期，未设全局字节上限。

## 多域名与 Traefik

[routes] 的键为小写域名。auto 根据路径前缀或 containerd 的 ns 参数选择仓库，固定域名直接对应一个仓库。冲突返回 400，未知域名返回 404（/ready 除外）。镜像仓库前缀必须已配置，含点的路径首段按域名处理。

将 config.toml 和 compose.traefik.yaml 的 example.com 域名同步替换为自己的域名，确保外部网络、DNS、websecure 入口和证书可用。默认服务允许匿名使用，请先配置来源限制与带宽策略。GitHub 完整 URL 模式需保留路径双斜杠，也可使用 /github.com/OWNER/REPO.git。不要向公共代理提交凭据。脚本中的下载地址可能被改写，运行前检查内容。

```sh
docker compose -f compose.yaml -f compose.traefik.yaml up -d --pull always
docker pull reg-ghcr.example.com/oras-project/oras:latest
docker compose -f compose.yaml -f compose.traefik.yaml down
```

## 源码构建和测试

```sh
(cd web && npm ci && npm run build)
(cd src && go test ./... && CGO_ENABLED=0 go build -o ../registryflow .)
./registryflow
```

使用 Node.js 24、Go 1.26。先构建前端生成 src/dist。Actions 还会构建容器并拉取真实镜像。packaging 目录提供 nFPM 模板，未发布系统安装包。
