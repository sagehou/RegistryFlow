import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FileCode2,
  GitBranch,
  History,
  Layers,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
  Box,
} from "lucide-react";
import { Command } from "cmdk";
import { OTPInput, REGEXP_ONLY_DIGITS } from "input-otp";
import { Toaster, toast } from "sonner";
import {
  useFloating,
  useHover,
  useFocus,
  useDismiss,
  useRole,
  useInteractions,
  FloatingPortal,
  offset,
  flip,
  shift,
  autoUpdate,
} from "@floating-ui/react";
import { parse, stringify } from "smol-toml";
import { load, api, type State, type Config } from "./api";
import { Registries } from "./Registries";
import { Overview } from "./Overview";
import { Modal, ConfirmDialog } from "./Modal";
import { HistoryView } from "./HistoryView";
import { ConfigEditor } from "./ConfigEditor";
import { TotpSettings } from "./TotpSettings";
import "./style.css";

const pageItems = [
  { id: "overview", name: "系统概览", desc: "实时运行指标、吞吐趋势与仓库健康状态", icon: Activity, group: "运行" },
  { id: "modules", name: "服务模块", desc: "控制对外开放的代理、下载与检索能力", icon: SlidersHorizontal, group: "运行" },
  { id: "registries", name: "镜像仓库", desc: "管理共享入口、独立业务域名与上游仓库映射", icon: Layers, group: "运行" },
  { id: "access", name: "访问策略", desc: "配置来源 IP、DDNS 白名单与仓库路径访问范围", icon: ShieldCheck, group: "配置与策略" },
  { id: "config", name: "配置文件", desc: "直接检查并更新运行中的 TOML 文档", icon: FileCode2, group: "配置与策略" },
  { id: "history", name: "变更历史", desc: "查看历史配置快照、逐行对比差异或按需回滚", icon: History, group: "配置与策略" },
  { id: "settings", name: "系统设置", desc: "实例信息、认证会话与运行环境说明", icon: Settings, group: "系统" },
] as const;

function LogoGlyph({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className="logo-svg">
      <rect width="32" height="32" rx="9" fill="currentColor" className="logo-bg" />
      <path d="M16 6.5 25 11.6v8.8L16 25.5 7 20.4v-8.8L16 6.5Z" stroke="#8bd0aa" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M16 16 25 11.6M16 16v9.5M16 16 7 11.6" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" className="logo-inner" />
    </svg>
  );
}

function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: "right",
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip(), shift({ padding: 8 })],
  });
  const hover = useHover(context, { delay: { open: 350, close: 0 } });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);
  return (
    <>
      <span ref={refs.setReference} {...getReferenceProps()} className="tooltip-anchor">
        {children}
      </span>
      {open && (
        <FloatingPortal>
          <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} className="ui-tooltip">
            {label}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}

function Login({ initialError }: { initialError: boolean }) {
  const [show, setShow] = useState(false);
  const [user, setUser] = useState("admin");
  const [pw, setPw] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"password" | "otp">(
    new URLSearchParams(location.search).get("otp") === "required" ? "otp" : "password",
  );
  const [failed, setFailed] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [clientError, setClientError] = useState(() => {
    const f = new URLSearchParams(location.search).get("failed");
    if (f === "otp") return "动态验证码不正确，请重新输入";
    if (f === "expired") return "验证会话已过期，请重新登录";
    return "";
  });

  async function submitCredentials(otpValue?: string) {
    if (busy) return;
    setBusy(true);
    setClientError("");
    try {
      const body = new URLSearchParams({ username: user, "password": pw });
      if (step === "otp") body.set("otp", otpValue ?? otp);
      const res = await fetch("/api/v1/login", {
        method: "POST",
        body,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        let code = "";
        try {
          const data = (await res.json()) as { error?: string };
          code = data?.error || "";
        } catch {
          code = "";
        }
        if (code === "totp_required") {
          setOtp("");
          setStep("otp");
          setFailed(false);
          return;
        }
        if (code === "preauth_expired") {
          setOtp("");
          setStep("password");
          setPw("");
          setClientError("验证会话已过期或尝试次数过多，请重新输入密码。");
          return;
        }
        if (code === "invalid_totp") {
          setFailed(false);
          setClientError("动态验证码不正确或已过期，请重新输入。");
          setOtp("");
          return;
        }
        if (code === "too_many_attempts") {
          setClientError("尝试次数过多，请稍等片刻再试。");
          return;
        }
        if (code === "session_limit") {
          setClientError("当前活跃会话已达上限，请稍后重试或重启服务。");
          return;
        }
        if (step === "password") {
          setFailed(true);
          setClientError("");
        } else {
          setClientError("验证未通过，请重新输入密码和动态码。");
          setStep("password");
          setPw("");
          setOtp("");
        }
        return;
      }
      const next = new URL(location.href);
      next.search = "";
      location.replace(next.pathname + next.hash);
    } catch {
      setClientError("无法连接管理端服务，请检查网络后重试");
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step === "otp") {
      if (otp.length === 6) void submitCredentials();
      return;
    }
    void submitCredentials();
  }

  return (
    <main className="login-shell">
      <div className="login-grid">
        <section className="login-intro">
          <div className="login-brand">
            <LogoGlyph size={34} />
            <span>RegistryFlow</span>
          </div>
          <div className="login-copy">
            <span className="eyebrow-tag">CONTROL PLANE</span>
            <h1>清晰掌控，<br />每一条加速通道。</h1>
            <p>仓库映射、服务开关与访问策略集中管理。每次配置变更原子生效，历史版本随时可追溯。</p>
          </div>
          <dl className="login-points">
            <div>
              <dt><ShieldCheck size={16} /> 独立管理端口</dt>
              <dd>管理路由与业务端口隔离，独立鉴权</dd>
            </div>
            <div>
              <dt><History size={16} /> 快照可回溯</dt>
              <dd>保留最近 10 份有效配置快照</dd>
            </div>
          </dl>
        </section>

        <section className="login-card-wrap">
          <form className="login-card" action="/api/v1/login" method="post" onSubmit={submit} aria-labelledby="login-title">
            <div className="login-card-head">
              <span className="status-pill small"><span className="status-dot" />管理员认证</span>
              <h2 id="login-title">{step === "otp" ? "输入动态验证码" : "登录管理后台"}</h2>
              <p>{step === "otp" ? "打开身份验证器，输入当前显示的 6 位数字。" : "使用管理员凭据继续，会话有效期为 8 小时。"}</p>
            </div>

            {(failed || clientError) && (
              <div className="form-alert" role="alert">
                <AlertTriangle size={16} />
                <span>{clientError || (failed ? "用户名或密码不正确，请核对后重试。" : "")}</span>
              </div>
            )}

            {step === "password" ? (
              <>
                <div className="field">
                  <label htmlFor="login-username">用户名</label>
                  <input
                    id="login-username"
                    name="username"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={user}
                    onChange={(e) => { setUser(e.target.value); setFailed(false); }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="login-password">管理密码</label>
                  <div className="password-field">
                    <input
                      id="login-password"
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      name="password"
                      placeholder="输入 secrets 文件中的管理密码"
                      value={pw}
                      onChange={(e) => { setPw(e.target.value); setFailed(false); }}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      aria-label={show ? "隐藏密码" : "显示密码"}
                      aria-pressed={show}
                      onClick={() => setShow(!show)}
                    >
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <small className="field-hint">密码由服务器环境变量 ADMIN_PASSWORD_FILE 指向的文件提供</small>
                </div>

                <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
                  {busy ? "正在验证…" : "继续登录"}
                  <ArrowRight size={16} />
                </button>
              </>
            ) : (
              <div className="login-otp-step">
                <div className="otp-center">
                  <OTPInput
                    id="login-otp"
                    name="otp"
                    maxLength={6}
                    value={otp}
                    onChange={setOtp}
                    onComplete={(code: string) => { setOtp(code); void submitCredentials(code); }}
                    inputMode="numeric"
                    pasteTransformer={(text: string) => text.replace(/\D/g, "")}
                    autoComplete="one-time-code"
                    pattern={REGEXP_ONLY_DIGITS}
                    autoFocus
                    disabled={busy}
                    containerClassName="otp-container"
                    aria-label="6 位身份验证动态码"
                    render={({ slots }) => (
                      <div className="otp-slots" role="group" aria-label="6 位动态验证码">
                        {slots.map((slot, idx) => (
                          <div key={idx} className={`otp-slot ${slot.isActive ? "is-active" : ""}`}>
                            {slot.char}
                            {slot.isActive && <span className="otp-caret" aria-hidden="true" />}
                          </div>
                        ))}
                      </div>
                    )}
                  />
                </div>
                <p className="field-hint">支持直接粘贴 6 位数字。同一个验证码在一次登录成功后不可重复使用。</p>
                <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || otp.length !== 6}>
                  {busy ? "正在验证…" : "验证并进入控制台"}
                  <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-block"
                  disabled={busy}
                  onClick={() => { setStep("password"); setOtp(""); setPw(""); setClientError(""); setFailed(false); }}
                >
                  返回重新输入密码
                </button>
              </div>
            )}
          </form>
          <p className="login-footnote">RegistryFlow · 仅限授权管理员访问</p>
        </section>
      </div>
    </main>
  );
}

type PendingConfirm = {
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  danger?: boolean;
  action: () => Promise<void>;
} | null;

function Dashboard({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { status, cfg, tag, source, history: snapshots } = state;
  const initialIndex = pageItems.findIndex((p) => location.hash.slice(1) === p.id);
  const [page, setPage] = useState(initialIndex >= 0 ? initialIndex : 0);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("rf-sidebar") === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdSearch, setCmdSearch] = useState("");
  const cmdDialogRef = useRef<HTMLDialogElement | null>(null);

  const [text, setText] = useState(source);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [staleDetail, setStaleDetail] = useState("");
  const [confirm, setConfirm] = useState<PendingConfirm>(null);
  const [pendingNav, setPendingNav] = useState<{ kind: "nav"; target: number } | { kind: "refresh" } | null>(null);

  const [modules, setModules] = useState(cfg.modules);
  const [lists, setLists] = useState({ security: cfg.security, access: cfg.access });
  const [dns, setDNS] = useState<Record<string, string[]>>(status.ddns || {});
  const [policyValidated, setPolicyValidated] = useState(false);

  const configDirty = text !== source;
  const modulesDirty = JSON.stringify(modules) !== JSON.stringify(cfg.modules);
  const listsDirty = JSON.stringify(lists) !== JSON.stringify({ security: cfg.security, access: cfg.access });
  const hasUnsaved = configDirty || modulesDirty || listsDirty;

  useEffect(() => {
    setModules(cfg.modules);
    setLists({ security: cfg.security, access: cfg.access });
    setDNS(status.ddns || {});
    setText(source);
    setStale(false);
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const r = await api("status");
        const latest = await r.json();
        if (cancelled) return;
        setDNS(latest.ddns || {});
        const changed = latest.revision !== status.revision || !latest.diskMatches || latest.rejected;
        setStale(changed);
        setStaleDetail(changed ? (!latest.diskMatches ? "磁盘上的配置文件已被外部修改" : "运行版本已更新或最近一次重载被拒绝") : "");
      } catch (e) {
        if (!cancelled) {
          setStale(true);
          setStaleDetail("无法连接状态接口，配置可能已被更新");
        }
      }
    };
    const timer = window.setInterval(check, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status.revision]);

  useEffect(() => {
    if (cmdOpen) {
      const d = cmdDialogRef.current;
      if (d && !d.open) d.showModal();
      setCmdSearch("");
    } else if (cmdDialogRef.current?.open) {
      cmdDialogRef.current.close();
    }
  }, [cmdOpen]);

  const toggleTheme = useCallback(() => {
    window.dispatchEvent(new Event("toggle-theme"));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === "Escape" && mobileOpen) setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const readonly = stale || !status.managed || busy;
  const locked = readonly || status.schema !== 2;
  const pageMeta = pageItems[page]!;

  function go(i: number, force = false) {
    setMobileOpen(false);
    setCmdOpen(false);
    if (i === page) return;
    if (!force && hasUnsaved) {
      setPendingNav({ kind: "nav", target: i });
      return;
    }
    setText(source);
    setModules(cfg.modules);
    setLists({ security: cfg.security, access: cfg.access });
    setPage(i);
    history.replaceState(null, "", "#" + pageItems[i]!.id);
    document.title = `${pageItems[i]!.name} · RegistryFlow 管理后台`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function refreshNow(force = false) {
    if (!force && hasUnsaved) {
      setPendingNav({ kind: "refresh" });
      return;
    }
    setRefreshing(true);
    try {
      await refresh();
      toast.success("已同步最新配置与状态");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "刷新失败");
    } finally {
      setRefreshing(false);
    }
  }

  async function commit(body?: string, id?: string, check = false) {
    setBusy(true);
    try {
      if (id) {
        await api("history/" + encodeURIComponent(id) + "/rollback", "POST", undefined, tag);
      } else {
        await api("config/validate", "POST", body);
        if (check) return;
        await api("config", "PUT", body, tag);
      }
      await refresh();
      toast.success(id ? "快照已回滚并生效" : "配置已校验并热加载生效");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "操作失败";
      toast.error(msg, { duration: 6500 });
      throw e;
    } finally {
      setBusy(false);
    }
  }

  function savePatch(patch: Partial<Config>, title = "应用配置更改？") {
    setConfirm({
      title,
      description: "修改将合并到当前 TOML 文档并执行热加载。",
      detail: "表单保存会重新序列化对应字段，原文件中的注释与排版可能发生变化。",
      confirmLabel: "保存并应用",
      action: async () => {
        const doc = parse(source) as Record<string, unknown>;
        for (const [k, v] of Object.entries(patch)) {
          if (Array.isArray(v) || typeof v !== "object" || v === null) doc[k] = v;
          else Object.assign((doc[k] as Record<string, unknown>) ?? (doc[k] = {}), v);
        }
        await commit(stringify(doc));
      },
    });
  }

  const moduleMeta: Record<string, { title: string; desc: string; icon: typeof Layers }> = {
    registry: { title: "镜像代理", desc: "代理 Docker Registry v2 协议、Token 认证与镜像拉取", icon: Box },
    github: { title: "GitHub 文件", desc: "加速 Release、Raw、Archive 与 GitHub API 下载", icon: FileCode2 },
    git: { title: "Git 只读拉取", desc: "支持 git clone / fetch / pull 的只读 Smart HTTP", icon: GitBranch },
    search: { title: "镜像搜索", desc: "搜索 Docker Hub 仓库、查询标签与多架构信息", icon: Search },
    huggingface: { title: "Hugging Face", desc: "加速模型权重、LFS 与仓库文件下载", icon: Sparkles },
    offline: { title: "离线下载", desc: "将单个或批量镜像流式打包为 tar 供离线环境导入", icon: Layers },
  };

  const navGroups = ["运行", "配置与策略", "系统"];

  const sidebarContent = (
    <>
      <div className="sidebar-brand">
        <LogoGlyph size={32} />
        <div className="sidebar-brand-text">
          <strong>RegistryFlow</strong>
          <span>Console · {status.managed ? "托管模式" : "只读模式"}</span>
        </div>
        <button
          type="button"
          className="icon-btn sidebar-collapse-btn"
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            localStorage.setItem("rf-sidebar", next ? "1" : "0");
          }}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="控制台导航">
        {navGroups.map((group) => (
          <div key={group} className="nav-group">
            <p className="nav-group-label">{group}</p>
            {pageItems.map((item, index) => {
              if (item.group !== group) return null;
              const Icon = item.icon;
              const active = index === page;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => go(index)}
                  title={collapsed ? item.name : undefined}
                >
                  <Icon size={17} />
                  <span className="nav-item-text">{item.name}</span>
                  {item.id === "config" && configDirty && <span className="dirty-dot" aria-label="有未保存修改" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className={`sync-status ${stale || !status.diskMatches || status.rejected ? "warn" : "ok"}`}>
          <span className="sync-dot" />
          <div className="sync-copy">
            <strong>{stale || !status.diskMatches || status.rejected ? "配置未同步" : "配置运行正常"}</strong>
            <span className="mono">rev {status.revision} · v{status.schema}</span>
          </div>
        </div>
        <div className="sidebar-version mono">RegistryFlow {status.version}</div>
      </div>
    </>
  );

  const sourceOptions = (
    <label className="source-allow-row">
      <span className="source-allow-copy">
        <strong>仅允许白名单来源访问业务端口</strong>
        <small>开启后必须至少保留一条有效白名单规则；黑名单始终优先生效。管理后台使用独立认证，不受此项影响。</small>
      </span>
      <span className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={!!lists.security.allowOnly}
          disabled={locked}
          onChange={(e) => {
            setLists({ ...lists, security: { ...lists.security, allowOnly: e.target.checked } });
            setPolicyValidated(false);
          }}
        />
        <span className="switch-track" aria-hidden="true" />
      </span>
    </label>
  );

  return (
    <div className={`admin-shell ${collapsed ? "is-collapsed" : ""}`}>
      <a href="#main-content" className="skip-link">跳至主内容</a>

      <aside className="sidebar">{sidebarContent}</aside>

      {mobileOpen && (
        <>
          <div className="mobile-scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="sidebar sidebar-mobile" aria-label="移动端导航">
            <button type="button" className="icon-btn mobile-close" aria-label="关闭导航" onClick={() => setMobileOpen(false)}>
              <X size={18} />
            </button>
            {sidebarContent}
          </aside>
        </>
      )}

      <div className="admin-body">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="icon-btn mobile-menu-btn" aria-label="打开导航菜单" onClick={() => setMobileOpen(true)}>
              <Menu size={19} />
            </button>
            <div className="breadcrumb">
              <span>RegistryFlow</span>
              <ChevronRight size={13} />
              <strong>{pageMeta.name}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <button type="button" className="cmd-trigger" onClick={() => setCmdOpen(true)}>
              <Search size={14} />
              <span>搜索页面与操作…</span>
              <kbd>⌘K</kbd>
            </button>
            <span className={`mode-chip ${!status.managed ? "readonly" : ""}`}>
              {status.managed ? "可写" : "只读"}
            </span>
            <Tooltip label="刷新运行状态">
              <button type="button" className="icon-btn" aria-label="刷新运行状态" onClick={() => refreshNow()} disabled={refreshing}>
                <RefreshCw size={17} className={refreshing ? "spin" : ""} />
              </button>
            </Tooltip>
            <Tooltip label="切换深浅主题">
              <button type="button" className="icon-btn" aria-label="切换深浅主题" onClick={toggleTheme}>
                <Moon className="theme-icon-moon" size={17} />
                <Sun className="theme-icon-sun" size={17} />
              </button>
            </Tooltip>
            <Tooltip label="退出登录">
              <button
                type="button"
                className="icon-btn"
                aria-label="退出登录"
                onClick={async () => {
                  try {
                    await api("logout", "POST");
                    location.replace("/");
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "退出失败");
                  }
                }}
              >
                <LogOut size={17} />
              </button>
            </Tooltip>
          </div>
        </header>

        <main id="main-content" className="content-main" tabIndex={-1}>
          <div className="page-header">
            <div>
              <p className="page-kicker mono">REGISTRYFLOW / {String(page + 1).padStart(2, "0")}</p>
              <h1>{pageMeta.name}</h1>
              <p className="page-desc">{pageMeta.desc}</p>
            </div>
            <div className="page-header-actions">
              {hasUnsaved && <span className="unsaved-hint"><span className="dirty-dot" /> 有未应用的更改</span>}

            </div>
          </div>

          {stale && (
            <div className="notice-banner warning" role="alert">
              <AlertTriangle size={17} />
              <div className="notice-copy">
                <strong>运行配置与当前页面不一致</strong>
                <p>{staleDetail || "磁盘配置发生变化或连接中断。为避免覆盖外部修改，表单编辑已暂时锁定，请刷新同步。"}</p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => refreshNow()}>立即同步</button>
            </div>
          )}
          {status.schema !== 2 && (
            <div className="notice-banner info">
              <AlertTriangle size={17} />
              <div className="notice-copy">
                <strong>旧版配置格式（schema v{status.schema}）</strong>
                <p>表单功能仅支持 v2 格式。请前往「配置文件」页查看、编辑或迁移。</p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => go(4)}>打开配置文件</button>
            </div>
          )}
          {!status.managed && (
            <div className="notice-banner info">
              <ShieldCheck size={17} />
              <div className="notice-copy">
                <strong>当前为只读管理（ADMIN_MODE=readonly）</strong>
                <p>可查看运行指标与配置内容，修改和回滚已禁用。</p>
              </div>
            </div>
          )}

          <div className="page-content" key={page}>
            {page === 0 && (
              <div className="stack-lg">
                <Overview version={status.version} />
                <Registries
                  key={"compact-" + status.revision}
                  compact
                  cfg={cfg}
                  save={(patch) => savePatch(patch)}
                  locked={locked}
                  open={() => go(2)}
                />
              </div>
            )}

            {page === 1 && (
              <section className="card" aria-labelledby="modules-heading">
                <div className="card-head">
                  <div>
                    <h2 id="modules-heading">功能开关</h2>
                    <p className="muted-text">切换后立即热加载。被关闭的模块对应的前端入口与代理路由会停止响应。</p>
                  </div>
                  <span className="count-pill mono">{Object.values(modules).filter(Boolean).length} / {Object.keys(modules).length} 开启</span>
                </div>
                <fieldset disabled={locked} className="bare-fieldset">
                  <legend className="visually-hidden">服务模块开关</legend>
                  <ul className="module-list">
                    {Object.entries(modules).map(([key, value]) => {
                      const meta = moduleMeta[key] || { title: key, desc: "", icon: SlidersHorizontal };
                      const Icon = meta.icon;
                      return (
                        <li key={key} className={`module-row ${value ? "is-enabled" : ""}`}>
                          <span className="module-icon"><Icon size={19} /></span>
                          <label htmlFor={`mod-${key}`} className="module-copy">
                            <strong>{meta.title}</strong>
                            <span>{meta.desc}</span>
                          </label>
                          <div className="module-toggle-side">
                            <span className={`module-state-text ${value ? "on" : ""}`}>{value ? "已启用" : "已停用"}</span>
                            <span className="switch">
                              <input
                                id={`mod-${key}`}
                                type="checkbox"
                                role="switch"
                                checked={value}
                                onChange={() => setModules({ ...modules, [key]: !value })}
                              />
                              <span className="switch-track" aria-hidden="true" />
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
                <div className="section-action-bar">
                  {modulesDirty && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModules(cfg.modules)}>撤销更改</button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!modulesDirty || locked}
                    onClick={() => savePatch({ modules }, "保存模块开关？")}
                  >
                    保存并应用
                  </button>
                </div>
              </section>
            )}

            {page === 2 && (
              <Registries
                key={"full-" + status.revision}
                compact={false}
                cfg={cfg}
                save={(patch) => savePatch(patch)}
                locked={locked}
                open={() => {}}
              />
            )}

            {page === 3 && (
              <div className="stack-lg">
                <section className="card" aria-labelledby="source-policy-title">
                  <div className="card-head">
                    <div>
                      <h2 id="source-policy-title">来源地址策略</h2>
                      <p className="muted-text">限制哪些 IP、网段或 DDNS 域名可以访问业务端口。支持 IPv4、IPv6 与 CIDR。</p>
                    </div>
                    <span className="count-pill mono">白名单最多 16 个域名</span>
                  </div>
                  <fieldset disabled={locked} className="bare-fieldset policy-body">
                    <legend className="visually-hidden">来源地址白名单与黑名单</legend>
                    <div className="allow-only-box">{sourceOptions}</div>

                    <div className="policy-grid">
                      <div className="field">
                        <label htmlFor="sec-white">来源白名单 <span className="label-note">每行一条</span></label>
                        <textarea
                          id="sec-white"
                          rows={7}
                          className="mono"
                          placeholder={"192.0.2.0/24\n2001:db8::/64\nhome.example.com"}
                          value={(lists.security.whiteList || []).join("\n")}
                          onChange={(e) => {
                            setLists({ ...lists, security: { ...lists.security, whiteList: e.target.value.split("\n") } });
                            setPolicyValidated(false);
                          }}
                        />
                        <small className="field-hint">
                          {lists.security.allowOnly ? "仅白名单可访问，黑名单优先" : "当前仅用于豁免限流，未开启强制白名单"}
                        </small>
                      </div>
                      <div className="field">
                        <label htmlFor="sec-black">来源黑名单 <span className="label-note">仅支持 IP 与 CIDR</span></label>
                        <textarea
                          id="sec-black"
                          rows={7}
                          className="mono"
                          placeholder="198.51.100.24"
                          value={(lists.security.blackList || []).join("\n")}
                          onChange={(e) => {
                            setLists({ ...lists, security: { ...lists.security, blackList: e.target.value.split("\n") } });
                            setPolicyValidated(false);
                          }}
                        />
                        <small className="field-hint">命中黑名单的来源将被直接拒绝访问，优先于白名单。</small>
                      </div>
                    </div>

                    {Object.keys(dns).length > 0 && (
                      <div className="dns-section">
                        <h3>DDNS 域名解析状态</h3>
                        <div className="dns-grid">
                          {Object.entries(dns).map(([name, ips]) => (
                            <div key={name} className={`dns-card ${ips.length ? "ok" : "warn"}`}>
                              <span className="status-tag-dot" />
                              <div>
                                <strong className="mono">{name}</strong>
                                <p className="mono">{ips.length ? ips.join("、") : "暂无有效解析地址（暂停授权）"}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </fieldset>
                </section>

                <section className="card" aria-labelledby="access-policy-title">
                  <div className="card-head">
                    <div>
                      <h2 id="access-policy-title">仓库与路径范围</h2>
                      <p className="muted-text">按仓库或路径过滤拉取内容，支持通配符（例如 library/*）。留空表示不限制。</p>
                    </div>
                  </div>
                  <fieldset disabled={locked} className="bare-fieldset policy-body">
                    <legend className="visually-hidden">仓库与路径白名单与黑名单</legend>
                    <div className="policy-grid">
                      <div className="field">
                        <label htmlFor="acc-white">路径白名单 <span className="label-note">每行一条</span></label>
                        <textarea
                          id="acc-white"
                          rows={5}
                          className="mono"
                          placeholder="library/*&#10;octocat/*"
                          value={(lists.access.whiteList || []).join("\n")}
                          onChange={(e) => {
                            setLists({ ...lists, access: { ...lists.access, whiteList: e.target.value.split("\n") } });
                            setPolicyValidated(false);
                          }}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="acc-black">路径黑名单 <span className="label-note">每行一条</span></label>
                        <textarea
                          id="acc-black"
                          rows={5}
                          className="mono"
                          value={(lists.access.blackList || []).join("\n")}
                          onChange={(e) => {
                            setLists({ ...lists, access: { ...lists.access, blackList: e.target.value.split("\n") } });
                            setPolicyValidated(false);
                          }}
                        />
                      </div>
                    </div>
                  </fieldset>
                  <div className="section-action-bar">
                    <div className="left">
                      {policyValidated && (
                        <span className="validated-label"><CheckCircle2 size={14} /> 已通过服务端预校验</span>
                      )}
                    </div>
                    <div className="right">
                      {listsDirty && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLists({ security: cfg.security, access: cfg.access }); setPolicyValidated(false); }}>
                          撤销更改
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={!listsDirty || busy || status.schema !== 2}
                        onClick={async () => {
                          const clean = (v: Config["access"]) => ({
                            whiteList: (v.whiteList || []).map((i) => i.trim()).filter(Boolean),
                            blackList: (v.blackList || []).map((i) => i.trim()).filter(Boolean),
                          });
                          const patch = {
                            security: { ...clean(lists.security), allowOnly: !!lists.security.allowOnly },
                            access: clean(lists.access),
                          };
                          const doc = parse(source) as Record<string, unknown>;
                          Object.assign((doc.security as object) ?? (doc.security = {}), patch.security);
                          Object.assign((doc.access as object) ?? (doc.access = {}), patch.access);
                          try {
                            await commit(stringify(doc), undefined, true);
                            setPolicyValidated(true);
                            toast.success("策略校验通过，可保存并应用");
                          } catch {
                            setPolicyValidated(false);
                          }
                        }}
                      >
                        预校验规则
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!listsDirty || locked}
                        onClick={() => {
                          if (lists.security.allowOnly) {
                            const white = (lists.security.whiteList || []).map((x) => x.trim()).filter(Boolean);
                            if (!white.length) {
                              toast.error("开启仅白名单访问前，请至少添加一条白名单地址");
                              return;
                            }
                          }
                          const clean = (v: Config["access"]) => ({
                            whiteList: (v.whiteList || []).map((i) => i.trim()).filter(Boolean),
                            blackList: (v.blackList || []).map((i) => i.trim()).filter(Boolean),
                          });
                          savePatch(
                            {
                              security: { ...clean(lists.security), allowOnly: !!lists.security.allowOnly },
                              access: clean(lists.access),
                            },
                            "应用访问策略更改？",
                          );
                        }}
                      >
                        保存并应用
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {page === 4 && (
              <ConfigEditor
                source={source}
                text={text}
                onChange={setText}
                locked={readonly}
                readonly={readonly}
                busy={busy}
                onValidate={async (body) => {
                  try {
                    await api("config/validate", "POST", body);
                    toast.success("配置语法与字段校验通过");
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "校验未通过", { duration: 7000 });
                    throw e;
                  }
                }}
                onSave={async (body) => {
                  await commit(body);
                }}
              />
            )}

            {page === 5 && (
              <HistoryView
                history={snapshots}
                source={source}
                readonly={!status.managed}
                stale={stale || !status.diskMatches}
                onRollback={async (id) => {
                  await commit(undefined, id);
                }}
              />
            )}

            {page === 6 && (
              <div className="stack-lg">
                <section className="card" aria-labelledby="instance-info-title">
                  <div className="card-head">
                    <div>
                      <h2 id="instance-info-title">实例信息</h2>
                      <p className="muted-text">当前连接的服务端进程与配置状态</p>
                    </div>
                    <span className="status-tag is-on"><Check size={12} /> 已连接</span>
                  </div>
                  <dl className="info-table">
                    <div>
                      <dt>RegistryFlow 版本</dt>
                      <dd className="mono">{status.version}</dd>
                    </div>
                    <div>
                      <dt>配置格式版本</dt>
                      <dd className="mono">schema {status.schema}</dd>
                    </div>
                    <div>
                      <dt>运行配置修订号</dt>
                      <dd className="mono">r{status.revision}</dd>
                    </div>
                    <div>
                      <dt>管理权限</dt>
                      <dd>{status.managed ? "托管模式（可读写、自动归档快照）" : "只读模式（ADMIN_MODE=readonly）"}</dd>
                    </div>
                    <div>
                      <dt>磁盘一致性</dt>
                      <dd>{status.diskMatches ? "磁盘文件与运行配置一致" : "磁盘文件已被修改，尚未生效"}</dd>
                    </div>
                    <div>
                      <dt>当前会话</dt>
                      <dd>Cookie 会话认证 · 有效期 8 小时 · 重启服务后失效</dd>
                    </div>
                  </dl>
                </section>

                <TotpSettings enabled={state.totpEnabled} onChanged={refresh} />

                <section className="card" aria-labelledby="security-notes-title">
                  <div className="card-head">
                    <div>
                      <h2 id="security-notes-title">密码与部署安全</h2>
                      <p className="muted-text">管理凭据不从页面下发，也不保存在浏览器存储中。</p>
                    </div>
                  </div>
                  <ul className="info-notes">
                    <li><ShieldCheck size={17} /><span>管理员密码由服务器环境变量 <code>ADMIN_PASSWORD_FILE</code> 指向的单行文件提供（24–256 字节）。修改密码文件后需重建容器使其生效。</span></li>
                    <li><ShieldCheck size={17} /><span>公网开放管理后台时，建议通过 HTTPS 访问并将 <code>ADMIN_SECURE_COOKIE</code> 设为 <code>true</code>，同时在反向代理层限制来源 IP。</span></li>
                    <li><ShieldCheck size={17} /><span>上游代理凭据在读取配置与快照时会被自动脱敏替换，保存时占位符会还原为原凭据。</span></li>
                  </ul>
                </section>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* cmdk Command Palette inside native modal dialog */}
      <dialog
        ref={cmdDialogRef}
        className="cmd-palette-dialog"
        aria-label="快速命令面板"
        onCancel={(e) => {
          e.preventDefault();
          setCmdOpen(false);
        }}
        onClose={() => setCmdOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setCmdOpen(false);
        }}
      >
        <Command
          label="全局命令搜索"
          shouldFilter={true}
          loop
        >
          <div className="cmd-input-row">
            <Search size={17} />
            <Command.Input
              value={cmdSearch}
              onValueChange={setCmdSearch}
              placeholder="搜索页面、仓库或执行操作…"
            />
            <button type="button" className="esc-btn" onClick={() => setCmdOpen(false)}>ESC</button>
          </div>
          <Command.List className="cmd-list">
            <Command.Empty className="cmd-empty">没有找到匹配的页面或操作</Command.Empty>
            <Command.Group heading="页面导航" className="cmd-group">
              {pageItems.map((item, i) => (
                <Command.Item
                  key={item.id}
                  value={`${item.name} ${item.desc} ${item.id}`}
                  className="cmd-item"
                  onSelect={() => go(i)}
                >
                  <item.icon size={16} />
                  <span className="cmd-item-label">{item.name}</span>
                  <span className="cmd-item-hint">{item.desc}</span>
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="快捷操作" className="cmd-group">
              <Command.Item
                value="刷新 同步 配置 refresh sync"
                className="cmd-item"
                onSelect={() => { setCmdOpen(false); refreshNow(); }}
              >
                <RefreshCw size={16} />
                <span className="cmd-item-label">刷新运行状态</span>
                <kbd>R</kbd>
              </Command.Item>
              <Command.Item
                value="切换 深色 浅色 主题 theme dark light"
                className="cmd-item"
                onSelect={() => { setCmdOpen(false); toggleTheme(); }}
              >
                <Moon size={16} />
                <span className="cmd-item-label">切换深浅色主题</span>
              </Command.Item>
              <Command.Item
                value="校验 配置 validate config"
                className="cmd-item"
                onSelect={() => { setCmdOpen(false); go(4); }}
              >
                <ShieldCheck size={16} />
                <span className="cmd-item-label">前往配置文件校验</span>
              </Command.Item>
            </Command.Group>
            {Object.keys(cfg.registries || {}).length > 0 && (
              <Command.Group heading="仓库入口" className="cmd-group">
                {Object.keys(cfg.registries).map((rid) => (
                  <Command.Item
                    key={rid}
                    value={`${rid} ${cfg.registries[rid].upstream} 仓库 registry`}
                    className="cmd-item"
                    onSelect={() => go(2)}
                  >
                    <Layers size={16} />
                    <span className="cmd-item-label mono">{rid}</span>
                    <span className="cmd-item-hint">{cfg.registries[rid].enabled ? "已启用" : "已停用"}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
          <div className="cmd-footer">
            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
            <span><kbd>↵</kbd> 执行</span>
            <span className="cmd-footer-right">RegistryFlow</span>
          </div>
        </Command>
      </dialog>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title || ""}
        description={confirm?.description || ""}
        detail={confirm?.detail}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        busy={busy}
        onClose={() => !busy && setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await confirm.action();
            setConfirm(null);
          } catch {
            // toast already displayed by commit
          }
        }}
      />

      <ConfirmDialog
        open={!!pendingNav}
        title="离开当前页并放弃未保存的更改？"
        description="当前页面存在尚未应用的表单或 TOML 修改。"
        detail="离开后将重新加载服务端生效配置，未保存的输入不会被保留。"
        confirmLabel={pendingNav?.kind === "refresh" ? "放弃修改并刷新" : "放弃更改并离开"}
        danger
        onClose={() => setPendingNav(null)}
        onConfirm={async () => {
          const target = pendingNav;
          setPendingNav(null);
          if (!target) return;
          if (target.kind === "nav") {
            setText(source);
            setModules(cfg.modules);
            setLists({ security: cfg.security, access: cfg.access });
            go(target.target, true);
          } else {
            await refreshNow(true);
          }
        }}
      />

    </div>
  );
}

function App() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const refresh = useCallback(async () => {
    const next = await load();
    setState(next);
    setError("");
  }, []);

  useEffect(() => {
    const expire = () => {
      setState(null);
      setError("");
      setLoading(false);
    };
    const toggle = () => setDark((d) => !d);
    window.addEventListener("expired", expire);
    window.addEventListener("toggle-theme", toggle);
    refresh()
      .catch((e) => {
        const msg = String(e?.message || e || "");
        if (msg.includes("会话已过期") || msg.includes("401")) {
          setState(null);
          setError("");
        } else {
          setState(null);
          setError(msg || "连接失败");
        }
      })
      .finally(() => setLoading(false));
    return () => {
      window.removeEventListener("expired", expire);
      window.removeEventListener("toggle-theme", toggle);
    };
  }, [refresh]);

  useEffect(() => {
    localStorage.setItem("theme", dark ? "dark" : "light");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111512" : "#f4f3ee");
  }, [dark]);

  useEffect(() => {
    if (state) document.title = `${pageItems.find(p => location.hash.slice(1) === p.id)?.name || "管理后台"} · RegistryFlow`;
  }, [state]);

  return (
    <>
      {state ? (
        <Dashboard state={state} refresh={refresh} />
      ) : loading ? (
        <div className="boot-screen">
          <LogoGlyph size={40} />
          <div className="boot-bar"><span /></div>
          <p>{error || "正在连接管理端…"}</p>
          {error && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setError(""); setLoading(true); refresh().catch((e) => setError(String(e))).finally(() => setLoading(false)); }}>
              重试
            </button>
          )}
        </div>
      ) : error ? (
        <div className="card load-error-card">
          <LogoGlyph size={36} />
          <h1>暂时无法读取管理配置</h1>
          <p>{error}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setError(""); setLoading(true); refresh().catch((e) => setError(String(e?.message || e))).finally(() => setLoading(false)); }}>
            重新连接
          </button>
        </div>
      ) : (
        <Login initialError={new URLSearchParams(location.search).has("failed")} />
      )}
      <Toaster
        position="bottom-right"
        theme={dark ? "dark" : "light"}
        closeButton
        toastOptions={{ classNames: { toast: "rf-toast", title: "rf-toast-title", description: "rf-toast-desc" } }}
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
