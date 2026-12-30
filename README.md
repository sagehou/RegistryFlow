[简体中文](README.md) · [English](README.en.md)

# RegistryFlow

RegistryFlow 用一个容器提供镜像拉取、GitHub 文件下载、Git 只读访问和 Hugging Face 下载。数据流式转发，无需数据库或磁盘镜像缓存。

[客户端配置](docs/clients.md) · [部署手册](docs/deploy.md) · [管理后台](docs/admin.md) · [配置参考](docs/config.md) · [API](docs/api.md)

## 快速开始

在 Linux AMD64 或 ARM64 主机上安装 Docker 和 Compose，运行以下命令。Compose 会自动拉取匹配架构的预编译镜像。

```sh
git clone https://github.com/sagehou/RegistryFlow.git
cd RegistryFlow
docker compose up -d --pull always
curl -fsS http://127.0.0.1:5500/ready
```

打开 [代理首页](http://127.0.0.1:5500/)。默认仅限本机访问，管理后台需[单独启用](docs/admin.md)。

## 使用示例

同一个入口支持多个镜像仓库。省略仓库前缀时使用 Docker Hub。

```sh
docker pull 127.0.0.1:5500/library/hello-world:latest
docker pull 127.0.0.1:5500/ghcr.io/oras-project/oras:latest
docker pull 127.0.0.1:5500/registry.k8s.io/pause:3.10
```

Git 支持公开仓库的 clone、fetch 和 pull。推荐使用下方短路径，避免客户端或反代合并双斜杠。

```sh
git clone http://127.0.0.1:5500/github.com/octocat/Hello-World.git
git -C Hello-World fetch origin
curl -fL http://127.0.0.1:5500/raw.githubusercontent.com/octocat/Hello-World/master/README
```

管理后台支持修改仓库入口、控制服务模块、校验配置和恢复历史版本。对外开放前，请配置 HTTPS 和来源限制。

## 许可

基于 [HubProxy](https://github.com/sky22333/hubproxy/tree/77ece220eed26a2be12b03cf5f46173156ac55fb) 开发，遵循 [MIT 许可证](LICENSE)。
