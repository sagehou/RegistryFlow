[简体中文](api.md) · [English](api.en.md)

# 管理 API

默认地址为 `http://127.0.0.1:5501/api/v1`。使用表单登录并保存会话 Cookie。以下 Bash 示例读取服务状态，不修改配置。

```bash
(
set -eu
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base=http://127.0.0.1:5501/api/v1
sudo cat secrets/admin-password > "$tmp/password"
curl -fsS -c "$tmp/cookies" -d username=admin --data-urlencode password@<(printf %s "$(cat "$tmp/password")") "$base/login" >/dev/null
curl -fsS -b "$tmp/cookies" "$base/status"
curl -fsS -b "$tmp/cookies" -H 'X-RegistryFlow-Admin: 1' -X POST "$base/logout"
)
```

除登录外，写请求必须带 `X-RegistryFlow-Admin: 1`。配置正文为完整 TOML，使用 `Content-Type: application/toml`，上限 1 MiB。

| 路径 | 用途 |
|---|---|
| POST /login | 表单字段 username、password，成功返回 303 |
| POST /logout | 注销会话 |
| GET /status | 版本、模式与磁盘同步状态 |
| GET /metrics | 请求、流量和进程指标 |
| GET /config | 生效的源文件和 ETag |
| GET /config/effective | 含默认值的 v2 配置 |
| POST /config/validate | 仅校验 |
| PUT /config | 保存并应用 |
| GET /history | 最近十份快照 |
| GET /history/{id} | 查看快照 |
| POST /history/{id}/rollback | 恢复快照 |

保存和回滚时，将 GET /config 返回的 ETag 原样传给 If-Match。缺少版本返回 428，过期返回 412。收到 409 时，检查磁盘变更或需要重启的设置。422 表示配置无效。

非空 access.proxy 会显示为 `__REGISTRYFLOW_KEEP_PROXY__`。提交占位符保留原值，空字符串清除原值。历史回滚会恢复当时的代理凭据。

登录失败按来源限制，突发 10 次，每 3 秒恢复 1 次。全局容量 100，每秒恢复 10 次。错误请求超过限额返回 429，正确密码仍可登录。
