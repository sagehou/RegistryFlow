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

打开 [管理后台](http://127.0.0.1:5501/)，用 `admin` 和上一步显示的密码登录。远程部署可在电脑上运行以下命令，替换 SSH 地址，并保持连接。

```sh
ssh -N -L 5501:127.0.0.1:5501 -L 5500:127.0.0.1:5500 user@server
```

## 日常操作

- **镜像仓库**：共享入口填写域名，不含协议或端口。独立域名只分配给一个仓库。保存后用页面生成的地址测试拉取。
- **配置文件**：先校验，再保存。表单保存会重新排版并移除注释。旧版配置请直接编辑 TOML。
- **变更历史**：查看快照后选择回滚。最近 10 份被替换的有效配置保存在 `runtime-config/history/`。快照可能包含上游凭据，请限制备份访问。
- **系统概览**：曲线从打开页面开始采样。累计指标在进程重启后归零。

## 运行设置

后台启用后，默认生效文件是 `runtime-config/config.toml`。根目录的 `config.toml` 只用于首次复制。不要同时在后台和编辑器中写入同一文件。

| .env | 默认值 | 用途 |
|---|---|---|
| ADMIN_PORT | 5501 | 本机管理端口 |
| ADMIN_MODE | managed | 只读时设为 readonly |
| ADMIN_CONFIG_READ_ONLY | false | 只读模式同时设为 true |
| ADMIN_CONFIG_DIR | ./runtime-config | 配置与历史目录 |
| ADMIN_SECRET_FILE | ./secrets/admin-password | 单行密码文件，24–256 字节 |
| ADMIN_SECURE_COOKIE | false | 使用 HTTPS 时设为 true |

密码只从文件读取。更换后使用原 Compose 文件组合执行 `up -d --force-recreate`。会话有效期为 8 小时，重启后失效。

[部署与 Traefik](deploy.md) · [配置参考](config.md) · [API](api.md)
