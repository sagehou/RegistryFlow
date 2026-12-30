FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS ui
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build
FROM --platform=$BUILDPLATFORM golang:1.26-bookworm AS build
WORKDIR /src
COPY src/go.mod src/go.sum ./
RUN go mod download
COPY src/ ./
COPY --from=ui /app/src/dist/ ./dist/
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.Version=$VERSION" -o /registryflow .
FROM scratch
LABEL org.opencontainers.image.source="https://github.com/sagehou/RegistryFlow" \
      org.opencontainers.image.licenses="MIT"
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /registryflow /registryflow
USER 65532:65532
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/registryflow", "-healthcheck"]
EXPOSE 5000
ENTRYPOINT ["/registryflow"]
