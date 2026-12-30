# RegistryFlow 管理后台与 API

主服务默认不启动管理端口。浏览器打开管理端口即可使用内嵌的 Web 后台。管理接口与代理共用一个进程和一份业务配置。管理凭据和监听参数属于部署设置，不接受业务配置文件修改。

## 首次部署

以下命令适用于普通 Linux Docker Engine，镜像内 UID/GID 为 65532。容器需要写入专用目录，才能原子替换配置。示例不会覆盖已有配置或密码。已有部署请先把实际使用的 config.toml 放进 runtime-config，确保只有一个实例管理这个目录。

```bash
set -eu
mkdir -p secrets
chmod 700 secrets
sudo install -d -o 65532 -g 65532 -m 700 runtime-config
if ! sudo test -e runtime-config/config.toml; then
  sudo install -o 65532 -g 65532 -m 600 config.toml runtime-config/config.toml
fi
if ! sudo test -e secrets/admin-password; then
  (umask 077 && openssl rand -hex 32 > secrets/admin-password)
  sudo chown 65532:65532 secrets/admin-password
fi
docker compose -f compose.yaml -f compose.admin.yaml up -d
```

默认管理地址为 http://127.0.0.1:5501，用户名为 admin。使用 `sudo cat secrets/admin-password` 在本机查看随机密码。请勿提交该文件或将密码放入 URL。密码变更后需重建容器。

使用原生表单 POST /api/v1/login（username 和 password）登录，成功返回 303 和 HttpOnly、SameSite=Strict 的会话 Cookie。会话最多 8 小时，重启失效，POST /api/v1/logout 主动注销。除登录外，写请求须带 X-RegistryFlow-Admin: 1。旧 Basic 脚本需要改用 Cookie。HTTPS 反代请使用独立管理主机名，保留 Host 并覆盖 X-Forwarded-Proto 为 https，设置 ADMIN_SECURE_COOKIE=true。宿主机端口只绑定回环地址，容器内 5001 仍可被同网络容器访问。避免连接不可信网络，不要将其加入公开的代理路由。远程管理可用 SSH 端口转发，反向代理须使用 HTTPS 和访问限制。公共端口 5000 拒绝 /api/v1 路径。默认 Compose 单文件挂载不支持写入。

| 参数 | 用途 |
|---|---|
| ADMIN_MODE | 默认 off。附加 compose.admin.yaml 后默认 managed。readonly 只允许状态、读取和校验。 |
| ADMIN_CONFIG_DIR | 管理版 Compose 挂载目录，默认 ./runtime-config。启用此覆盖文件后以该目录为准，内含 config.toml。 |
| ADMIN_CONFIG_READ_ONLY | 使用 readonly 时同步设为 true，使容器挂载只读。 |
| ADMIN_SECRET_FILE | 宿主机密码文件路径，默认 ./secrets/admin-password。 |
| ADMIN_PORT | 宿主机回环端口，默认 5501。 |
| ADMIN_ADDR | 二进制直接运行默认 127.0.0.1:5001，Compose 在容器内监听 0.0.0.0:5001。 |
| ADMIN_PASSWORD_FILE | 进程读入的密码文件，单行 24–256 字节。启用管理但凭据缺失或无效时拒绝启动。 |

二进制直跑时设置 ADMIN_MODE、ADMIN_PASSWORD_FILE 和 CONFIG_PATH。管理模式下配置须是常规文件，历史目录权限为 0700。只读模式可接入 ConfigMap。业务配置不包含管理员密码，回滚不会更改管理员身份。

## 接口

所有接口要求认证。所有写方法（含校验）要求 X-RegistryFlow-Admin: 1。发送配置时 Content-Type 为 application/toml，上限 1 MiB。响应禁止缓存。

| 方法与路径 | 行为 |
|---|---|
| GET /api/v1/status | 进程版本、配置版本、模式、schema、最近文件加载是否失败、磁盘是否与生效内容一致 |
| GET /api/v1/config | 返回最后一次生效的源 TOML 和强 ETag。使用它作为编辑基线。 |
| GET /api/v1/config/effective | 返回包含默认值和旧环境变量覆盖的规范化 v2 TOML，适合检查迁移结果。 |
| POST /api/v1/config/validate | 校验完整 TOML，不落盘、不切换运行时。 |
| PUT /api/v1/config | 提交完整 TOML，必须带 If-Match。 |
| GET /api/v1/history | 最近 10 个被替换的有效版本，按归档时间倒序排列。source 指触发归档的操作 file、api 或 rollback。 |
| GET /api/v1/history/{id} | 查看脱敏后的旧配置，可与当前配置比较。 |
| POST /api/v1/history/{id}/rollback | 使用历史原文走同一套校验与提交流程，必须带当前 If-Match。回滚前的版本仍可恢复。 |

## 读取、修改、回滚

以下 Bash 示例依赖 curl、jq 和常规命令行工具，在本机项目目录运行。临时认证文件仅保留在本次子 Shell 内。示例切换一次搜索模块并回滚；测试期间请避免其他管理者同时修改。

```bash
(
set -euo pipefail
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sudo cat secrets/admin-password > "$tmp/password"
base=http://127.0.0.1:5501/api/v1
api() { curl -fsS -b "$tmp/cookies" -H 'X-RegistryFlow-Admin: 1' "$@"; }
login() {
  curl -fsS --retry 8 --retry-connrefused -c "$tmp/cookies" -d username=admin --data-urlencode password@<(printf %s "$(cat "$tmp/password")") "$base/login" >/dev/null
  api -f "$base/status" >/dev/null
}
login
etag() { awk 'tolower($1)=="etag:" {gsub(/\r/,"",$2);print $2}' "$1"; }
api "$base/status" | jq
api -D "$tmp/head" "$base/config" > "$tmp/before.toml"
sed 's/^search = true/search = false/' "$tmp/before.toml" > "$tmp/after.toml"
if cmp -s "$tmp/before.toml" "$tmp/after.toml"; then echo '没有匹配的搜索开关'; exit 1; fi
api -H 'Content-Type: application/toml' --data-binary "@$tmp/after.toml" "$base/config/validate"
api -D "$tmp/saved" -X PUT -H "If-Match: $(etag "$tmp/head")" -H 'Content-Type: application/toml' --data-binary "@$tmp/after.toml" "$base/config" | jq -e '.changed'
id=$(api "$base/history" | jq -er '.[0].id')
api "$base/history/$id" | cmp - "$tmp/before.toml"
api -X POST -H "If-Match: $(etag "$tmp/saved")" "$base/history/$id/rollback"
)
```

## 冲突和恢复

- ETag 在有效内容改变或进程重启时更新。缺少 If-Match 返回 428，使用过期值返回 412。请重新读取并比较，不要自动覆盖。
- 外部写入尚未生效或磁盘文件无效时返回 409 disk_changed。检查 status 和日志，先在宿主机修复磁盘文件。修改监听地址、端口或 H2C 返回 409 restart_required，需要手动修改并重启。
- 配置校验失败返回 422。归档或写入失败返回 500，当前运行版本保持不变。受管理目录应位于本地文件系统，使用专用目录并限制写权限。程序在提交前复查磁盘内容，无法锁住不遵守协议的外部编辑器，请避免同时写同一文件。
- 归档保存被替换的 TOML 原文，位于配置目录的 history/，文件权限为 0600。历史随目录持久化，原文可能包含上游敏感信息，请同等保护备份。旧环境变量不会被归档，回滚旧格式仍采用当前环境变量。
- API 将非空 access.proxy 替换为 __REGISTRYFLOW_KEEP_PROXY__。提交该占位符保留现有文件中的值，提交空串清除。含代理值时服务重新序列化 TOML，注释及排版可能改变。请勿在普通注释或其他字段中写入密码。管理员密码始终从独立文件获取。

## 网页操作

Ctrl / ⌘ + K 搜索页面。表单以当前 v2 文件为基础重新序列化 TOML，会移除注释，需保留格式请在配置文件页编辑。旧格式仅开放源码编辑。历史记录只在 managed 下可用。仪表盘从 /api/v1/metrics 读取进程内累计请求和响应体字节，曲线仅记录打开页面后的采样。

## Traefik v3

使用 Docker provider、websecure 和已有通配符证书时，采用 [完整双路由覆盖文件](../compose.traefik-admin.yaml)。不要叠加 compose.traefik.yaml。两条 router 都显式绑定 service，分别指向 5000 和 5001。若出现 404，先查 Traefik access log 的 RouterName，再查 RegistryFlow 生效域名。只有业务域名应登记到 sharedHosts，管理域名不加入业务入口。

建议仅让 Traefik 和 RegistryFlow 加入专用桥接网络。先选择与现有路由不重叠的网段，例如执行以下命令，替换最后的容器名。为保证重建后仍可用，请同时在 Traefik 自身 Compose 中持久声明该 external 网络并固定其 ipv4_address，保留原有网络。

```bash
docker network create --subnet 172.30.214.0/28 registryflow-edge
docker network connect --ip 172.30.214.2 registryflow-edge traefik
```

在项目的 .env 中填写以下变量，两个域名须不同。确保 DNS 和 TLS 已就绪，并为管理路由配置自己的 IP 白名单或访问策略。

```dotenv
REGISTRYFLOW_EDGE=registryflow-edge
TRAEFIK_IP=172.30.214.2
REGISTRY_HOST=reg.example.com
ADMIN_HOST=reg-admin.example.com
```

按首次部署章节准备配置目录和密码，将 runtime-config/config.toml 的 sharedHosts 加入实际 REGISTRY_HOST。已运行的实例也可在后台编辑共享入口。使用 Compose 2.24.4 以上或 v5，覆盖文件清除宿主机映射。

```bash
docker compose -f compose.yaml -f compose.admin.yaml -f compose.traefik-admin.yaml config
docker compose -f compose.yaml -f compose.admin.yaml -f compose.traefik-admin.yaml up -d
```

管理 API 默认只用 TCP 对端地址。仅当直接对端匹配 ADMIN_TRUSTED_PROXY_IP 时，采用该代理追加到 X-Forwarded-For 最右侧的 IP。不要开启不受限的 forwardedHeaders.insecure。后台登录失败按 IP（IPv6 /64）限流，突发 10 次，每 3 秒恢复 1 次，另有全局容量 100、每秒恢复 10 次。只对错误凭据返回 429，正确密码仍可登录。计数存于内存。独立网络只限制容器间可达性，外部访问仍由 Traefik 入口策略控制。
