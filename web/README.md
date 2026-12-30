[简体中文](README.md) · [English](README.en.md)

# RegistryFlow Web

[代理首页](../README.md)使用 Vue，[管理后台](../docs/admin.md)使用 React。Docker 镜像已包含两个界面。

## 从源码构建

在项目根目录使用 Node.js 24 和 Go 1.26.12 执行以下命令。

```sh
(cd web && npm ci && npm run build)
(cd src && go test ./... && CGO_ENABLED=0 go build -o ../registryflow .)
./registryflow
```
