FROM node:24-bookworm-slim AS ui
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build
FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY src/go.mod src/go.sum ./
RUN go mod download
COPY src/ ./
COPY --from=ui /app/src/dist/ ./dist/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.Version=0.1.0-dev" -o /registryflow .
FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /registryflow /registryflow
USER 65532:65532
EXPOSE 5000
ENTRYPOINT ["/registryflow"]
