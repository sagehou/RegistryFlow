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
  security: Lists & { allowOnly: boolean };
  access: Lists;
};
type Lists = { whiteList: string[]; blackList: string[] };
export type Snapshot = { id: string; archived: string; source: string };

export type Status = {
  revision: number;
  schema: number;
  managed: boolean;
  rejected: boolean;
  version: string;
  diskMatches: boolean;
  ddns?: Record<string, string[]>;
};

const messages: Record<string, string> = {
  disk_changed: "磁盘配置已在外部修改，请先刷新同步后再保存",
  stale_revision: "配置已被其他会话更新，请刷新后再试",
  restart_required: "监听地址或端口变更需要重启容器后生效，请通过配置文件页修改并在服务器重启",
  invalid_toml: "TOML 语法或代理占位符无效，请检查格式",
  readonly: "当前实例处于只读模式，无法修改配置",
  totp_required: "请输入身份验证器中的 6 位动态码",
  invalid_totp: "动态验证码不正确或已过期，请核对后重试",
  preauth_expired: "登录验证超时或尝试次数过多，请返回重新输入密码",
  totp_already_enabled: "二次验证已经开启",
  totp_enrollment_expired: "绑定会话已过期，请重新开始绑定",
  totp_unavailable: "二次验证密钥文件异常，请检查服务器上的 admin-totp.json",
  write_failed: "写入服务器文件失败，请检查挂载目录权限或是否开启了只读挂载",
  invalid_config: "配置校验未通过",
  invalid_form: "登录表单无效，请重试",
  unauthorized: "会话已过期或凭据无效，请重新登录",
  too_many_attempts: "尝试次数过多，请稍后再试",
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
    throw Error(messages.unauthorized);
  }
  if (!r.ok) {
    let detail = "";
    let code = "";
    try {
      const e = (await r.json()) as { error?: string; detail?: string };
      code = e.error || "";
      detail = e.detail || "";
    } catch {
      detail = "";
    }
    throw Error(detail ? `${messages[code] || code}：${detail}` : messages[code] || code || `请求失败 (${r.status})`);
  }
  return r;
}

export async function load() {
  const status = (await (await api("status")).json()) as Status;
  const [raw, effective] = await Promise.all([
    api("config"),
    api("config/effective"),
  ]);
  const tag = raw.headers.get("etag") || "";
  if (tag !== (effective.headers.get("etag") || "")) {
    throw Error("加载期间配置发生变化，请重试");
  }
  const source = await raw.text();
  const cfg = parse(await effective.text()) as unknown as Config;
  let totpEnabled = false;
  try {
    totpEnabled = Boolean((await (await api("totp")).json()).enabled);
  } catch {
    totpEnabled = false;
  }
  return {
    status,
    source,
    cfg,
    tag,
    totpEnabled,
    history: status.managed
      ? ((await (await api("history")).json()) as Snapshot[])
      : [],
  };
}
export type State = Awaited<ReturnType<typeof load>>;

export async function apiForm(path: string, params: Record<string, string>) {
  const r = await fetch("/api/v1/" + path, {
    method: "POST",
    body: new URLSearchParams(params),
    headers: {
      "X-RegistryFlow-Admin": "1",
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });
  if (!r.ok) {
    let code = "";
    try {
      const e = (await r.json()) as { error?: string };
      code = e.error || "";
    } catch {
      code = "";
    }
    if (r.status === 401 && code === "unauthorized") {
      throw new Error("管理密码不正确，请重新输入");
    }
    throw new Error(messages[code] || code || `请求失败 (${r.status})`);
  }
  return r;
}
