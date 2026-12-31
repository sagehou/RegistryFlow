[简体中文](admin.md) · [English](admin.en.md)

# 管理后台

以下命令在项目根目录执行，适用于常规 Linux Docker Engine。首次启用前，请将当前使用的配置备份。

## 首次启用

容器以 UID/GID 65532 运行。以下命令只在文件不存在时创建配置和随机密码。若原配置不在项目根目录，请将复制命令中的源文件换成实际路径。

```sh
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
docker compose -f compose.yaml -f compose.admin.yaml up -d --pull always
sudo cat secrets/admin-password
```

打开 [管理后台](http://127.0.0.1:5501/)，用 `admin` 和上一步显示的密码登录。默认不要求二次验证码；可在「系统设置 → 两步验证（TOTP）」中开启。远程部署可在电脑上运行以下命令，替换 SSH 地址，并保持连接。

```sh
ssh -N -L 5501:127.0.0.1:5501 -L 5500:127.0.0.1:5500 user@server
```

## 日常操作

- **镜像仓库**：共享入口填写域名，不含协议或端口。独立域名只分配给一个仓库。保存后用页面生成的地址测试拉取。
- **配置文件**：先校验，再保存。表单保存会重新排版并移除注释。旧版配置请直接编辑 TOML。
- **变更历史**：查看快照后选择回滚。最近 10 份被替换的有效配置保存在 `runtime-config/history/`。快照可能包含上游凭据，请限制备份访问。
- **系统概览**：曲线从打开页面开始采样。累计指标在进程重启后归零。
- **两步验证（TOTP）**：在「系统设置」点击「开启两步验证」，用验证器 App（Google Authenticator、1Password、Bitwarden 等）扫描二维码添加密钥，再输入验证器上的 6 位动态码确认；无法扫码时可展开「无法扫码？手动输入密钥」使用分组 Base32 密钥或 `otpauth://` 链接。开启后登录需要先输密码、再输 6 位动态码。

## 两步验证与恢复

- 密钥独立保存在配置目录下的 `runtime-config/admin-totp.json`（权限 `0600`），可用环境变量 `ADMIN_TOTP_FILE` 指定其他容器内路径。它不会写进 `config.toml`，因此改配置、回滚快照或热加载都不会改变二次验证状态。
- 密钥文件权限必须是 `0600`，否则服务拒绝启动。同一个动态码成功登录后不能再次使用；预登录凭证有效期为 5 分钟、最多尝试 5 次。
- 关闭两步验证需要在已登录状态下输入当前管理密码与当前 6 位动态码。关闭后会注销除当前会话以外的其他登录会话。
- **验证器丢失的恢复方法**：在服务器上停止容器，删除宿主机 `runtime-config/admin-totp.json`（若配置了 `ADMIN_TOTP_FILE` 且指向其他挂载文件则删除对应文件），再执行 `docker compose -f compose.yaml -f compose.admin.yaml up -d --force-recreate` 恢复密码登录。

## 运行设置

> 升级说明：管理后台现在把宿主机配置目录挂载到容器 `/config`（`CONFIG_PATH=/config/config.toml`），使历史快照和 `admin-totp.json` 都保存在同一个宿主机目录中。如果你从旧的单文件 `/config.toml` 挂载升级，宿主机原有的 `runtime-config/config.toml` 和 `runtime-config/history/` 会原位继续生效，无需手动迁移。启用二次验证后请勿把 `ADMIN_CONFIG_READ_ONLY` 设为 `true`，否则无法写入密钥文件。
后台启用后，默认生效文件是 `runtime-config/config.toml`。根目录的 `config.toml` 只用于首次复制。不要同时在后台和编辑器中写入同一文件。

| .env | 默认值 | 用途 |
|---|---|---|
| ADMIN_PORT | 5501 | 本机管理端口 |
| ADMIN_MODE | managed | 只读时设为 readonly |
| ADMIN_CONFIG_READ_ONLY | false | 只读模式同时设为 true |
| ADMIN_CONFIG_DIR | ./runtime-config | 配置与历史目录 |
| ADMIN_SECRET_FILE | ./secrets/admin-password | 单行密码文件，24–256 字节 |
| ADMIN_SECURE_COOKIE | false | 使用 HTTPS 时设为 true |
| ADMIN_TOTP_FILE | 配置目录下的 admin-totp.json | 二次验证密钥文件路径，权限须为 0600 |

密码只从文件读取。更换后使用原 Compose 文件组合执行 `up -d --force-recreate`。会话有效期为 8 小时，重启后失效。

[部署与 Traefik](deploy.md) · [配置参考](config.md) · [API](api.md)
