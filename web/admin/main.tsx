import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  ChartColumn,
  PanelLeft,
  X,
  ShieldCheck,
  History,
  FileCode,
  Search,
  LogOut,
  RefreshCw,
  Moon,
  Sun,
  Eye,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { Command } from "cmdk";
import { Toaster, toast } from "sonner";
import { useDropzone } from "react-dropzone";
import { useFloating, offset, flip, shift } from "@floating-ui/react";
import { DayPicker } from "react-day-picker";
import { zhCN } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { parse, stringify } from "smol-toml";
import { load, api, type State, type Config } from "./api";
import { Registries } from "./Registries";
import { Overview } from "./Overview";
import "./style.css";

const pages = [
  "系统概览",
  "服务模块",
  "镜像仓库",
  "访问策略",
  "配置文件",
  "变更历史",
  "系统设置",
];
const icons = [
  ChartColumn,
  SlidersHorizontal,
  Layers,
  ShieldCheck,
  FileCode,
  History,
  Settings,
];
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <path
        fill="currentColor"
        d="M2 8 16 0l14 8-5 3-9-5-9 5v11l-5-3zM10 13l7-4 5 3-7 4v12l-5-3zM18 18l12-7v12l-12 7z"
      />
    </svg>
  );
}
function Login() {
  const [show, toggle] = useState(false);
  return (
    <form action="/api/v1/login" method="post">
      <Logo />
      <h1>登录管理后台</h1>
      <small>使用 RegistryFlow 管理员账号登录</small>
      <label>
        用户名
        <input
          required
          autoComplete="username"
          name="username"
          defaultValue="admin"
        />
      </label>
      <label>
        密码
        <input
          type={show ? "text" : "password"}
          autoComplete="current-password"
          required
          name="password"
        />
        <button
          type="button"
          aria-label="显示密码"
          onClick={() => toggle(!show)}
        >
          <Eye size={16} />
        </button>
      </label>
      {location.search === "?failed" && <p role="alert">用户名或密码有误</p>}
      <button className="primary">登录</button>
    </form>
  );
}
function Dashboard({
  state,
  refresh,
}: {
  state: State;
  refresh: () => Promise<void>;
}) {
  const { status, cfg, tag, source, history } = state;
  const [page, go] = useState(0),
    [cmd, show] = useState(false),
    [text, write] = useState(source),
    [preview, view] = useState(""),
    [busy, lock] = useState(false);
  const [date, pick] = useState<Date>(),
    [calendar, expand] = useState(false);
  const { refs, floatingStyles } = useFloating({
    middleware: [offset(6), flip(), shift()],
  });
  const { getRootProps, getInputProps } = useDropzone({
    multiple: false,
    maxSize: 1048576,
    onDropAccepted: async (files) => write(await files[0].text()),
    onDropRejected: () => toast.error("请选择一个不超过 1 MiB 的文件"),
  });
  useEffect(() => {
    const hot = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show((x) => !x);
      }
    };
    window.addEventListener("keydown", hot);
    return () => window.removeEventListener("keydown", hot);
  }, []);
  const [stale, mark] = useState(false);
  useEffect(() => {
    mark(false);
    const timer = setInterval(async () => {
      try {
        const latest = await (await api("status")).json();
        setDNS(latest.ddns || {});
        mark(
          latest.revision !== status.revision ||
            !latest.diskMatches ||
            latest.rejected,
        );
      } catch {
        mark(true);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [status]);
  const readonly = stale || !status.managed || busy;
  const locked = readonly || status.schema !== 2;
  function navigate(i: number) {
    if (text !== source && !confirm("放弃未保存的配置文件修改？")) return;
    write(source);
    go(i);
    show(false);
    expand(false);
    view("");
  }
  async function commit(body?: string, id?: string, check = false) {
    lock(true);
    try {
      if (id) await api("history/" + id + "/rollback", "POST", undefined, tag);
      else {
        await api("config/validate", "POST", body);
        if (check) {
          toast.success("校验通过");
          return;
        }
        await api("config", "PUT", body, tag);
      }
      toast.success("配置已生效");
      await refresh();
    } catch (e) {
      toast.error(String(e));
    } finally {
      lock(false);
    }
  }
  function save(patch: Partial<Config>) {
    if (!confirm("保存并热加载？表单会重排 TOML 并移除注释。")) return;
    const doc = parse(source);
    for (const [k, v] of Object.entries(patch)) {
      if (Array.isArray(v)) doc[k] = v;
      else Object.assign((doc[k] ??= {}), v);
    }
    commit(stringify(doc));
  }
  const [menu, toggleMenu] = useState(false);
  const [dns, setDNS] = useState<Record<string, string[]>>(status.ddns || {});
  const [modules, change] = useState(cfg.modules);
  const [lists, update] = useState({
    security: cfg.security,
    access: cfg.access,
  });
  const [instance, reset] = useState(0);
  useEffect(() => {
    change(cfg.modules);
    setDNS(status.ddns || {});
    update({ security: cfg.security, access: cfg.access });
    write(source);
    view("");
    reset((i) => i + 1);
  }, [state]);
  return (
    <>
      <div className="bar">
        <small>{status.managed ? "admin" : "admin · 只读"}</small>
        <button onClick={() => show(true)} aria-label="搜索">
          <Search /> <span>搜索页面</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button
          aria-label="注销"
          onClick={async () => {
            try {
              await api("logout", "POST");
              location.replace("/");
            } catch (e) {
              toast.error(String(e));
            }
          }}
        >
          <LogOut />
        </button>
      </div>
      <button
        className="mobileMenu"
        aria-label="导航"
        onClick={() => toggleMenu(!menu)}
      >
        {menu ? <X /> : <PanelLeft />}
      </button>
      {menu && <div className="scrim" onClick={() => toggleMenu(false)} />}
      <nav className={menu ? "expanded" : ""}>
        {pages.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={name}
              className={page === i ? "selected" : ""}
              onClick={() => {
                toggleMenu(false);
                navigate(i);
              }}
            >
              <Icon />
              {name}
            </button>
          );
        })}
        <small>
          {!stale && status.diskMatches && !status.rejected
            ? "● 配置已同步"
            : "○ 磁盘配置未生效"}{" "}
          · r{status.revision}
        </small>
      </nav>
      <main data-page={page}>
        <div className="line">
          <div>
            <h1>{pages[page]}</h1>
            <small>
              {
                [
                  "查看代理运行状态与仓库配置",
                  "选择允许使用的代理功能",
                  "管理共享入口、独立域名与上游地址",
                  "设置来源 IP 与仓库访问范围",
                  "检查并更新运行中的 TOML 配置",
                  "查看最近十份配置快照，按需恢复",
                  "查看当前实例与管理模式",
                ][page]
              }
            </small>
          </div>
          <button
            className="right"
            aria-label="刷新"
            onClick={() => {
              if (page === 0 || confirm("刷新并丢弃未保存的修改？"))
                refresh().catch((e) => toast.error(String(e)));
            }}
          >
            <RefreshCw /> <span>刷新</span>
          </button>
        </div>
        {stale && (
          <p role="alert">配置有变化或连接中断，请检查磁盘配置并刷新页面。</p>
        )}
        {status.schema !== 2 && <p>旧版配置，请通过配置文件页编辑。</p>}
        {page === 0 && <Overview />}
        {(page === 0 || page === 2) && (
          <Registries
            key={instance + "-" + page}
            compact={!page}
            cfg={cfg}
            save={save}
            locked={locked}
            open={() => go(2)}
          />
        )}
        {page === 1 && (
          <fieldset disabled={locked}>
            {Object.entries(modules).map(([key, value]) => (
              <label className="line row" key={key}>
                {(
                  {
                    github: "GitHub 文件",
                    git: "Git 拉取",
                    registry: "镜像代理",
                    search: "镜像搜索",
                    huggingface: "Hugging Face",
                    offline: "离线下载",
                  } as Record<string, string>
                )[key] || key}
                <input
                  className="right"
                  type="checkbox"
                  role="switch"
                  checked={value}
                  onChange={() => change({ ...modules, [key]: !value })}
                />
              </label>
            ))}
            <button className="primary" onClick={() => save({ modules })}>
              保存并应用
            </button>
          </fieldset>
        )}
        {page === 3 && (
          <fieldset disabled={locked}>
            {(["security", "access"] as const).map((scope) => (
              <section key={scope}>
                <h3>
                  {scope === "access" ? "仓库与路径" : "来源地址"} · 每行一条
                </h3>
                {scope === "security" && (
                  <>
                    <label className="line row">
                      仅允许白名单访问代理
                      <input type="checkbox" role="switch" className="right"
                        checked={!!lists.security.allowOnly}
                        onChange={e => update({...lists, security:{...lists.security,allowOnly:e.target.checked}})} />
                    </label>
                    <p>关闭时白名单仅免限流。黑名单优先，管理后台单独认证。</p>
                    <small>支持 IPv4、IPv6 和 CIDR。白名单还支持 DDNS 域名，每分钟解析一次，失败时撤销该域名的授权。</small>
                    {Object.entries(dns).map(([name,ips])=><p key={name}>{name} · {ips.join("、") || "暂无有效地址"}</p>)}
                  </>
                )}
                {(["whiteList", "blackList"] as const).map((k) => (
                  <label key={k}>
                    {k === "whiteList" ? "白名单" : "黑名单"}
                    <textarea
                      placeholder={scope === "security" && k === "whiteList" ? "192.0.2.0/24\n2001:db8::/64\nhome.example.com" : undefined}
                      value={lists[scope][k]?.join("\n") || ""}
                      onChange={(e) =>
                        update({
                          ...lists,
                          [scope]: {
                            ...lists[scope],
                            [k]: e.target.value.split("\n"),
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </section>
            ))}
            <button
              className="primary"
              onClick={() => {
                const clean = (v: Config["access"]) => ({
                  whiteList: (v.whiteList || [])
                    .map((i) => i.trim())
                    .filter(Boolean),
                  blackList: (v.blackList || [])
                    .map((i) => i.trim())
                    .filter(Boolean),
                });
                save({
                  security: { ...clean(lists.security), allowOnly: !!lists.security.allowOnly },
                  access: clean(lists.access),
                });
              }}
            >
              保存并应用
            </button>
          </fieldset>
        )}
        {page === 4 && (
          <>
            <div className="drop" {...getRootProps()}>
              <input {...getInputProps()} />
              拖入或选择 TOML 文件以预览
            </div>
            <textarea
              className="code"
              aria-label="配置文件"
              spellCheck={false}
              value={text}
              onChange={(e) => write(e.target.value)}
            />
            <button
              disabled={busy}
              onClick={() => commit(text, undefined, true)}
            >
              校验
            </button>
            <button
              className="primary"
              disabled={readonly}
              onClick={() => {
                if (confirm("替换当前配置并热加载？")) commit(text);
              }}
            >
              保存并应用
            </button>
          </>
        )}
        {page === 5 && (
          <>
            <button ref={refs.setReference} onClick={() => expand(!calendar)}>
              {date?.toLocaleDateString() || "按日期筛选"}
            </button>
            {calendar && (
              <div
                className="calendar"
                ref={refs.setFloating}
                style={floatingStyles}
              >
                <DayPicker
                  locale={zhCN}
                  mode="single"
                  selected={date}
                  onSelect={(d) => {
                    pick(d);
                    expand(false);
                  }}
                />
              </div>
            )}
            {!history.length && (
              <p>
                {status.managed ? "暂无历史版本" : "只读模式下不可访问历史"}
              </p>
            )}
            {history
              .filter(
                (h) =>
                  !date ||
                  new Date(h.archived).toDateString() === date.toDateString(),
              )
              .map((h) => (
                <div key={h.id} className="line row">
                  {new Date(h.archived).toLocaleString()} · {h.source}
                  <button
                    className="right"
                    onClick={async () => {
                      try {
                        view(await (await api("history/" + h.id)).text());
                      } catch (e) {
                        toast.error(String(e));
                      }
                    }}
                  >
                    查看
                  </button>
                  <button
                    disabled={readonly}
                    onClick={() => {
                      if (confirm("恢复此快照，包括当时的代理凭据？"))
                        commit(undefined, h.id);
                    }}
                  >
                    回滚
                  </button>
                </div>
              ))}
            {preview && <pre>{preview}</pre>}
          </>
        )}
        {page === 6 && (
          <>
            <p>RegistryFlow　{status.version}</p>
            <p>配置格式　v{status.schema}</p>
            <p>管理模式　{status.managed ? "可写" : "只读"}</p>
            <p>管理员密码由 ADMIN_PASSWORD_FILE 提供，更换密码后请重建容器。</p>
          </>
        )}
      </main>
      <Command.Dialog open={cmd} onOpenChange={show} label="搜索页面">
        <Command.Input placeholder="搜索页面…" />
        <Command.List>
          <Command.Empty>无匹配结果</Command.Empty>
          {pages.map((name, i) => (
            <Command.Item key={name} onSelect={() => navigate(i)}>
              {name}
            </Command.Item>
          ))}
        </Command.List>
      </Command.Dialog>
    </>
  );
}
function App() {
  const [state, set] = useState<State | null>(),
    [error, fail] = useState(""),
    [dark, theme] = useState(localStorage.theme === "dark");
  async function refresh() {
    set(await load());
  }
  useEffect(() => {
    const expire = () => set(null);
    window.addEventListener("expired", expire);
    refresh().catch((e) => fail(String(e)));
    return () => window.removeEventListener("expired", expire);
  }, []);
  useEffect(() => {
    localStorage.theme = dark ? "dark" : "light";
    document.documentElement.dataset.theme = localStorage.theme;
  }, [dark]);
  return (
    <>
      <header>
        <Logo />
        RegistryFlow
        <button
          aria-label="切换主题"
          className="right"
          onClick={() => theme(!dark)}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      {state === null ? (
        <Login />
      ) : state ? (
        <Dashboard state={state} refresh={refresh} />
      ) : (
        <p>{error || "正在加载…"}</p>
      )}
      <Toaster theme={dark ? "dark" : "light"} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
