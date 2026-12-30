[简体中文](config.md) · [English](config.en.md)

# 配置参考

默认使用 [config.toml](../config.toml)。启用后台后，编辑 `runtime-config/config.toml`。用 `GET /api/modules` 查看生效模块。

## 仓库与域名

每个共享域名只在 sharedHosts 中填写一次。独立域名只属于一个仓库，不能同时用作共享入口。修改域名时同步更新 DNS、证书和反代规则。

| 拉取地址 | 上游 |
|---|---|
| reg.example.com/library/alpine:latest | Docker Hub |
| reg.example.com/ghcr.io/org/app:latest | GHCR |
| reg-ghcr.example.com/org/app:latest | GHCR |

将对应仓库的 enabled 设为 false 可停用该仓库的独立入口、共享路径和离线下载。以下开关默认开启。

| 配置 | 功能 |
|---|---|
| modules.registry | 镜像拉取与认证 |
| modules.github | GitHub 文件、归档与 API |
| modules.git | Git 只读拉取 |
| modules.huggingface | 模型及 LFS 下载 |
| modules.offline | 单个或批量镜像打包下载 |
| modules.search | Docker Hub 搜索和标签 |
| server.enableFrontend | 代理首页 |
| tokenCache.enabled | 内存缓存 |

Git 兼容 `/github.com/`、`/https://github.com/` 和 `/https:/github.com/`。文件代理和 Git 拉取可独立关闭。

## 限流

rateLimit 按 IPv4 地址或 IPv6 /64 分配令牌桶。requestLimit 为容量，periodHours 为从空桶补满的小时数。默认可突发 5000 次，之后每 2.16 秒恢复一个令牌，耗尽时返回 429。最多保留 10000 个来源，满时淘汰最近最少使用的记录。

## 热加载

单文件挂载时，部分编辑器替换文件后容器仍读取旧内容。只使用代理时，可将配置复制到专用目录，在 .env 设置 `REGISTRYFLOW_CONFIG=./runtime-config` 后重建容器。后台已使用目录挂载。

服务监听文件变更，每 10 秒复查。无效更新会保留上一份有效配置，请在重启前修复磁盘文件。修改 server.host、server.port 或 server.enableH2C 需重启。

## 旧版迁移

未设置 schema 或 schema 为 1 时仍支持旧 routes 和环境变量。迁移时将 auto 域名移至 sharedHosts，将固定域名移至对应仓库的 hosts，列出所有需要的仓库并写入环境变量覆盖值。删除 routes，再设置 `schema = 2`。可用管理 API 的 config/effective 检查结果，手动还原脱敏的代理值。
