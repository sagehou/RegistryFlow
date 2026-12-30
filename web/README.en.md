[简体中文](README.md) · [English](README.en.md)

# RegistryFlow Web

The [proxy homepage](../README.en.md) uses Vue and the [admin console](../docs/admin.en.md) uses React. Both are included in the Docker image.

## Build from source

Run these commands from the repository root with Node.js 24 and Go 1.26.12.

```sh
(cd web && npm ci && npm run build)
(cd src && go test ./... && CGO_ENABLED=0 go build -o ../registryflow .)
./registryflow
```
