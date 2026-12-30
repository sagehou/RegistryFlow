import { parse } from "smol-toml";
export type Registry = {
  hosts: string[];
  enabled: boolean;
  upstream: string;
  authHost: string;
  authType: string;
};
export type Config = {
  schema: number;
  registries: Record<string, Registry>;
  modules: Record<string, boolean>;
  sharedHosts: string[];
  security: Lists & {allowOnly: boolean};
  access: Lists;
};
type Lists = { whiteList: string[]; blackList: string[] };
export type Snapshot = { id: string; archived: string; source: string };
const messages: Record<string, string> = {
  disk_changed: "磁盘配置已变化，请刷新后重试",
  stale_revision: "配置已经更新，请刷新后重试",
  restart_required: "监听设置需要重启，请在服务器修改",
  invalid_toml: "TOML 格式或代理占位符无效",
  readonly: "当前为只读模式",
};
export async function api(
  path: string,
  method = "GET",
  body?: string,
  tag = "",
) {
  const r = await fetch("/api/v1/" + path, {
    method,
    body,
    headers: {
      "X-RegistryFlow-Admin": "1",
      "Content-Type": "application/toml",
      "If-Match": tag,
    },
  });
  if (r.status === 401) {
    window.dispatchEvent(new Event("expired"));
    throw Error("请登录");
  }
  if (!r.ok) {
    const e = await r.json();
    throw Error(messages[e.error] || e.detail || e.error);
  }
  return r;
}
export async function load() {
  const status = await (await api("status")).json();
  const [raw, effective] = await Promise.all([
    api("config"),
    api("config/effective"),
  ]);
  const tag = raw.headers.get("etag")!;
  if (tag !== effective.headers.get("etag")) throw Error("配置已更新，请刷新");
  const source = await raw.text();
  const cfg = parse(await effective.text()) as unknown as Config;
  return {
    status,
    source,
    cfg,
    tag,
    history: status.managed
      ? ((await (await api("history")).json()) as Snapshot[])
      : [],
  };
}
export type State = Awaited<ReturnType<typeof load>>;
