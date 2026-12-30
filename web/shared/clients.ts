export const catalogs: Record<string, [string, string]> = {
  "docker.io": ["Docker Hub", "library/hello-world:latest"],
  "ghcr.io": ["GHCR", "oras-project/oras:latest"],
  "quay.io": ["Quay", "prometheus/prometheus:latest"],
  "registry.k8s.io": ["Kubernetes", "pause:3.10"],
  "mcr.microsoft.com": ["Microsoft", "dotnet/runtime:8.0"],
  "gcr.io": ["Google Cloud", "distroless/static-debian12:latest"],
};
export function sample(id: string) {
  return catalogs[id]?.[1] ?? "org/app:tag";
}
export function guide(id: string, shared: boolean, url: URL, input: string) {
  const { host, origin, protocol } = url;
  const tls = protocol === "https:";
  const hub = id === "docker.io";
  const raw = input.trim();
  const name = raw.startsWith(id + "/") ? raw.slice(id.length + 1) : raw;
  const path = hub && !name.includes("/") ? "library/" + name : name;
  const prefix = shared && !hub ? host + "/" + id : host;
  const image = prefix + "/" + path;
  const source = id + "/" + path;
  const valid =
    /^[a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/.test(
      name,
    ) &&
    !(name.includes("/") && name.split("/")[0]?.includes(".")) &&
    /^[a-z0-9.-]+(?::\d+)?$/.test(id);
  const daemon =
    hub && tls ? JSON.stringify({ "registry-mirrors": [origin] }, null, 2) : "";
  const upstream = hub ? "registry-1.docker.io" : id;
  const tools = [
    {
      label: "Docker",
      note: hub
        ? "直接拉取，无需修改 Docker 配置。"
        : "Docker 的 registry-mirrors 仅适用于 Docker Hub。此仓库请使用下方完整镜像名。",
      blocks: [
        { title: "直接拉取", code: "docker pull " + image },
        ...(daemon
          ? [
              {
                title:
                  "可选 · /etc/docker/daemon.json 或 Docker Desktop → Docker Engine",
                code: daemon,
              },
            ]
          : []),
      ],
      after: daemon
        ? "合并到现有 JSON 后重启 Docker。Docker Desktop 使用 Apply & Restart。"
        : "",
    },
    {
      label: "Compose",
      note: "将 image 字段用于现有服务，或保存为 compose.yaml 后执行 docker compose pull。",
      blocks: [
        {
          title: "compose.yaml",
          code: 'services:\n  app:\n    image: "' + image + '"',
        },
      ],
    },
    {
      label: "containerd",
      note: "确认 CRI 已启用 certs.d。首次修改 config_path 后重启 containerd。",
      blocks: [
        {
          title: "/etc/containerd/certs.d/" + id + "/hosts.toml",
          code:
            'server = "https://' +
            upstream +
            '"\n\n[host."' +
            origin +
            '"]\n  capabilities = ["pull", "resolve"]',
        },
        {
          title: "验证",
          code:
            "sudo ctr images pull --hosts-dir /etc/containerd/certs.d " +
            source,
        },
      ],
    },
    {
      label: "K3s",
      note: "在每个拉取镜像的节点合并 mirrors，重启对应的 k3s 或 k3s-agent 服务。",
      blocks: [
        {
          title: "/etc/rancher/k3s/registries.yaml",
          code:
            'mirrors:\n  "' +
            id +
            '":\n    endpoint:\n      - "' +
            origin +
            '"',
        },
        { title: "验证", code: "sudo k3s crictl pull " + source },
      ],
    },
    {
      label: "Podman",
      note: "直接拉取或在系统配置中添加镜像源。",
      blocks: [
        { title: "直接拉取", code: "podman pull " + image },
        ...(tls
          ? [
              {
                title:
                  "/etc/containers/registries.conf.d/registryflow-" +
                  id +
                  ".conf",
                code:
                  '[[registry]]\nprefix = "' +
                  id +
                  '"\nlocation = "' +
                  id +
                  '"\n\n[[registry.mirror]]\nlocation = "' +
                  prefix +
                  '"',
              },
            ]
          : []),
      ],
    },
    {
      label: "nerdctl",
      note: "直接使用代理镜像地址。",
      blocks: [{ title: "拉取", code: "nerdctl pull " + image }],
    },
    {
      label: "Skopeo",
      note: "检查远程镜像信息，无需启动容器。",
      blocks: [{ title: "查看镜像", code: "skopeo inspect docker://" + image }],
    },
  ];
  return { tools, valid, image, tls };
}
