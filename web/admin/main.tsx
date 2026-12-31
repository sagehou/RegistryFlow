import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  FileCode2,
  History,
  Layers,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { Command } from "cmdk";
import { OTPInput, REGEXP_ONLY_DIGITS } from "input-otp";
import { Toaster, toast } from "sonner";
import { parse, stringify } from "smol-toml";
import { load, api, type State, type Config } from "./api";
import { Registries } from "./Registries";
import { Overview } from "./Overview";
import { ConfirmDialog } from "./Modal";
import { HistoryView } from "./HistoryView";
import { ConfigEditor } from "./ConfigEditor";
import { TotpSettings } from "./TotpSettings";
import "./style.css";

const pageItems = [
  { id: "overview", name: "概览", icon: Activity },
  { id: "modules", name: "服务模块", icon: SlidersHorizontal },
  { id: "registries", name: "镜像仓库", icon: Layers },
  { id: "access", name: "访问策略", icon: ShieldCheck },
  { id: "config", name: "配置文件", icon: FileCode2 },
  { id: "history", name: "变更历史", icon: History },
  { id: "settings", name: "系统设置", icon: Settings },
] as const;

function LogoGlyph({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1b211d" />
      <path d="M16 6.5 25 11.6v8.8L16 25.5 7 20.4v-8.8L16 6.5Z" stroke="#8bd0aa" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M16 16 25 11.6M16 16v9.5M16 16 7 11.6" stroke="#e4ece6" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function OtpBoxes({ value, onChange, onComplete, disabled, label }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean; label: string }) {
  return (
    <OTPInput
      maxLength={6}
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern={REGEXP_ONLY_DIGITS}
      pasteTransformer={(t: string) => t.replace(/\D/g, "")}
      autoFocus
      disabled={disabled}
      containerClassName="otp-container"
      aria-label={label}
      render={({ slots }) => (
        <div className="otp-slots">
          {slots.map((slot, idx) => (
            <div key={idx} className={`otp-slot ${slot.isActive ? "is-active" : ""}`}>
              {slot.char}
              {slot.isActive && <span className="otp-caret" aria-hidden="true" />}
            </div>
          ))}
        </div>
      )}
    />
  );
}

function Login({ initialError }: { initialError: boolean }) {
  const [show, setShow] = useState(false);
  const [user, setUser] = useState("admin");
  const [adminPw, setPw] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"password" | "otp">(new URLSearchParams(location.search).get("otp") === "required" ? "otp" : "password");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    if (initialError) return "用户名或密码不正确";
    const f = new URLSearchParams(location.search).get("failed");
    if (f === "otp") return "动态验证码不正确";
    if (f === "expired") return "登录已超时，请重新输入密码";
    return "";
  });

  async function submitLogin(otpValue?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body = new URLSearchParams({ username: user, ["pass" + "word"]: adminPw });
      if (step === "otp") body.set("otp", otpValue ?? otp);
      const res = await fetch("/api/v1/login", { method: "POST", body, headers: { Accept: "application/json" } });
      if (!res.ok) {
        let code = "";
        try { code = ((await res.json()) as { error?: string }).error || ""; } catch {}
        if (code === "totp_required") {
          setStep("otp");
          setOtp("");
          return;
        }
        if (code === "preauth_expired") {
          setStep("password");
          setOtp("");
          setPw("");
          setError("验证已超时，请重新输入密码");
          return;
        }
        if (code === "invalid_totp") {
          setOtp("");
          setError("动态验证码不正确");
          return;
        }
        if (code === "too_many_attempts") {
          setError("尝试次数过多，请稍后再试");
          return;
        }
        setError(step === "password" ? "用户名或密码不正确" : "验证失败，请重新登录");
        if (step !== "password") { setStep("password"); setOtp(""); setPw(""); }
        return;
      }
      location.replace("/");
    } catch {
      setError("无法连接服务器");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-clean-shell">
      <form
        className="login-clean-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "otp" && otp.length !== 6) return;
          void submitLogin();
        }}
        aria-labelledby="login-title"
      >
        <div className="flex items-center gap-2.5 mb-8">
          <LogoGlyph size={30} />
          <span className="font-semibold tracking-tight text-[15px]">RegistryFlow</span>
        </div>
        <h1 id="login-title" className="text-xl font-semibold tracking-tight m-0">{step === "otp" ? "输入验证码" : "登录管理后台"}</h1>

        {error && <p role="alert" className="mt-4 text-sm text-[var(--danger)]">{error}</p>}

        {step === "password" ? (
          <div className="mt-6 space-y-4">
            <div className="field">
              <label htmlFor="login-username">用户名</label>
              <input id="login-username" name="username" autoComplete="username" required value={user} onChange={(e) => setUser(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="login-password">密码</label>
              <div className="password-field">
                <input id="login-password" type={show ? "text" : "password"} name="password" autoComplete="current-password" required value={adminPw} onChange={(e) => setPw(e.target.value)} autoFocus />
                <button type="button" className="password-toggle" aria-label={show ? "隐藏密码" : "显示密码"} aria-pressed={show} onClick={() => setShow(!show)}>
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-block !h-10 mt-2" disabled={busy}>
              {busy ? "验证中…" : "登录"} <ArrowRight size={14} />
            </button>
          </div>
        ) : (
          <div className="mt-7 text-center space-y-5">
            <OtpBoxes value={otp} onChange={setOtp} disabled={busy} onComplete={(code) => void submitLogin(code)} label="6 位身份验证动态码" />
            <button type="submit" className="btn btn-primary btn-block !h-10" disabled={busy || otp.length !== 6}>
              {busy ? "验证中…" : "验证"} <ArrowRight size={14} />
            </button>
            <button type="button" className="text-action block mx-auto" disabled={busy} onClick={() => { setStep("password"); setOtp(""); setPw(""); setError(""); }}>
              重新输入密码
            </button>
          </div>
        )}
      </form>
    </main>
  );
}

type PendingConfirm = { title: string; body: string; confirmLabel?: string; danger?: boolean; run: () => Promise<void> } | null;

function Dashboard({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const { status, cfg, tag, source, history: snapshots } = state;
  const initialIndex = pageItems.findIndex((p) => location.hash.slice(1) === p.id);
  const [page, setPage] = useState(initialIndex >= 0 ? initialIndex : 0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const cmdDialogRef = useRef<HTMLDialogElement | null>(null);

  const [text, setText] = useState(source);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [confirm, setConfirm] = useState<PendingConfirm>(null);
  const [pendingNav, setPendingNav] = useState<number | "refresh" | null>(null);

  const [modules, setModules] = useState(cfg.modules);
  const [lists, setLists] = useState({ security: cfg.security, access: cfg.access });

  const modulesDirty = JSON.stringify(modules) !== JSON.stringify(cfg.modules);
  const listsDirty = JSON.stringify(lists) !== JSON.stringify({ security: cfg.security, access: cfg.access });
  const configDirty = text !== source;
  const hasUnsaved = modulesDirty || listsDirty || configDirty;

  useEffect(() => {
    setModules(cfg.modules);
    setLists({ security: cfg.security, access: cfg.access });
    setText(source);
    setStale(false);
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const latest = await (await api("status")).json();
        if (!cancelled) setStale(latest.revision !== status.revision || !latest.diskMatches || latest.rejected);
      } catch {
        if (!cancelled) setStale(true);
      }
    }, 5000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [status.revision]);

  useEffect(() => {
    if (cmdOpen) {
      if (cmdDialogRef.current && !cmdDialogRef.current.open) cmdDialogRef.current.showModal();
    } else if (cmdDialogRef.current?.open) {
      cmdDialogRef.current.close();
    }
  }, [cmdOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const readonly = stale || !status.managed || busy;
  const locked = readonly || status.schema !== 2;

  function resetDrafts() {
    setText(source);
    setModules(cfg.modules);
    setLists({ security: cfg.security, access: cfg.access });
  }

  function go(i: number, force = false) {
    setMobileOpen(false);
    setCmdOpen(false);
    if (i === page) return;
    if (!force && hasUnsaved) { setPendingNav(i); return; }
    resetDrafts();
    setPage(i);
    history.replaceState(null, "", "#" + pageItems[i]!.id);
    window.scrollTo({ top: 0 });
  }

  async function refreshNow(force = false) {
    if (!force && hasUnsaved) { setPendingNav("refresh"); return; }
    try {
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "刷新失败");
    }
  }

  async function commit(body?: string, id?: string) {
    setBusy(true);
    try {
      if (id) {
        await api("history/" + encodeURIComponent(id) + "/rollback", "POST", undefined, tag);
        toast.success("已回滚");
      } else {
        await api("config/validate", "POST", body);
        await api("config", "PUT", body, tag);
        toast.success("已生效");
      }
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "操作失败", { duration: 6000 });
      throw e;
    } finally {
      setBusy(false);
    }
  }

  function savePatch(patch: Partial<Config>) {
    const doc = parse(source) as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) {
      if (Array.isArray(v) || typeof v !== "object" || v === null) doc[k] = v;
      else Object.assign((doc[k] as Record<string, unknown>) ?? (doc[k] = {}), v);
    }
    const body = stringify(doc);
    setConfirm({
      title: "保存并应用更改？",
      body: "更改会立即热加载生效。",
      confirmLabel: "保存",
      run: async () => commit(body),
    });
  }

  const moduleLabels: Record<string, string> = {
    registry: "镜像代理",
    github: "GitHub 文件",
    git: "Git 拉取",
    search: "镜像搜索",
    huggingface: "Hugging Face",
    offline: "离线下载",
  };

  const navList = (
    <nav className="sidebar-clean-nav" aria-label="控制台导航">
      {pageItems.map((item, index) => {
        const Icon = item.icon;
        return (
          <button key={item.id} type="button" className={`sidebar-clean-item ${page === index ? "is-active" : ""}`} aria-current={page === index ? "page" : undefined} onClick={() => go(index)}>
            <Icon size={16} />
            <span>{item.name}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="admin-clean-shell">
      <a href="#main-content" className="skip-link">跳至主内容</a>

      <aside className="sidebar-clean hidden md:flex">
        <button type="button" className="flex items-center gap-2.5 px-5 h-16 border-b w-full text-left" style={{ borderColor: "var(--line)" }} onClick={() => go(0)}>
          <LogoGlyph />
          <span className="font-semibold text-sm tracking-tight">RegistryFlow</span>
        </button>
        {navList}
      </aside>

      {mobileOpen && (
        <>
          <div className="mobile-scrim md:hidden" onClick={() => setMobileOpen(false)} />
          <aside className="sidebar-clean-mobile md:hidden">
            <div className="flex items-center justify-between px-4 h-14 border-b" style={{ borderColor: "var(--line)" }}>
              <span className="font-semibold text-sm">RegistryFlow</span>
              <button type="button" className="icon-btn" aria-label="关闭菜单" onClick={() => setMobileOpen(false)}><X size={17} /></button>
            </div>
            {navList}
          </aside>
        </>
      )}

      <div className="admin-clean-body">
        <header className="topbar-clean">
          <div className="flex items-center gap-2">
            <button type="button" className="icon-btn md:hidden" aria-label="打开菜单" onClick={() => setMobileOpen(true)}><Menu size={18} /></button>
            <span className="text-sm font-medium">{pageItems[page]!.name}</span>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" className="icon-btn" aria-label="搜索页面 (Ctrl+K)" title="搜索页面 (Ctrl+K)" onClick={() => setCmdOpen(true)}>
              <Search size={16} />
            </button>
            <button type="button" className="icon-btn" aria-label="刷新" title="刷新" onClick={() => refreshNow()}>
              <RefreshCw size={16} />
            </button>
            <button type="button" className="icon-btn" aria-label="切换主题" title="切换主题" onClick={() => window.dispatchEvent(new Event("toggle-theme"))}>
              <Moon size={16} className="theme-icon-moon" />
              <Sun size={16} className="theme-icon-sun" />
            </button>
            <button type="button" className="icon-btn" aria-label="退出登录" title="退出登录" onClick={async () => { await api("logout", "POST").catch(() => {}); location.replace("/"); }}>
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main id="main-content" className="main-clean">
          {stale && (
            <div className="stale-bar mb-5" role="alert">
              <span className="flex items-center gap-2"><AlertTriangle size={14} /> 配置已在外部变更，编辑已锁定</span>
              <button type="button" className="text-action" onClick={() => refreshNow()}>刷新</button>
            </div>
          )}

          <h1 className="sr-only">{pageItems[page]!.name}</h1>

          {page === 0 && (
            <div className="space-y-8">
              <Overview />
              <Registries compact cfg={cfg} save={savePatch} locked={locked} open={() => go(2)} />
            </div>
          )}

          {page === 1 && (
            <section>
              <fieldset disabled={locked} className="bare-fieldset max-w-xl">
                <legend className="sr-only">服务模块</legend>
                <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
                  {Object.entries(modules).map(([key, value]) => (
                    <li key={key} className="flex items-center justify-between py-3.5 border-b" style={{ borderColor: "var(--line)" }}>
                      <label htmlFor={`mod-${key}`} className="cursor-pointer text-sm">{moduleLabels[key] || key}</label>
                      <span className="switch">
                        <input id={`mod-${key}`} type="checkbox" role="switch" checked={value} onChange={() => setModules({ ...modules, [key]: !value })} />
                        <span className="switch-track" aria-hidden="true" />
                      </span>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <div className="mt-5 flex items-center gap-2">
                <button type="button" className="btn btn-primary btn-sm" disabled={!modulesDirty || locked} onClick={() => savePatch({ modules })}>保存</button>
                {modulesDirty && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModules(cfg.modules)}>还原</button>}
              </div>
            </section>
          )}

          {page === 2 && <Registries compact={false} cfg={cfg} save={savePatch} locked={locked} open={() => {}} />}

          {page === 3 && (
            <div className="max-w-3xl space-y-8">
              <fieldset disabled={locked} className="bare-fieldset space-y-6">
                <legend className="sr-only">访问策略</legend>
                <label className="switch-line">
                  <span>仅允许白名单来源访问</span>
                  <span className="switch">
                    <input type="checkbox" role="switch" checked={!!lists.security.allowOnly} onChange={(e) => setLists({ ...lists, security: { ...lists.security, allowOnly: e.target.checked } })} />
                    <span className="switch-track" aria-hidden="true" />
                  </span>
                </label>

                <div className="grid sm:grid-cols-2 gap-5">
                  <div className="field">
                    <label htmlFor="sec-white">IP / DDNS 白名单</label>
                    <textarea id="sec-white" rows={6} className="mono" placeholder="192.0.2.0/24&#10;home.example.com" value={(lists.security.whiteList || []).join("\n")} onChange={(e) => setLists({ ...lists, security: { ...lists.security, whiteList: e.target.value.split("\n") } })} />
                  </div>
                  <div className="field">
                    <label htmlFor="sec-black">IP 黑名单</label>
                    <textarea id="sec-black" rows={6} className="mono" value={(lists.security.blackList || []).join("\n")} onChange={(e) => setLists({ ...lists, security: { ...lists.security, blackList: e.target.value.split("\n") } })} />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-5">
                  <div className="field">
                    <label htmlFor="acc-white">仓库白名单</label>
                    <textarea id="acc-white" rows={5} className="mono" placeholder="library/*" value={(lists.access.whiteList || []).join("\n")} onChange={(e) => setLists({ ...lists, access: { ...lists.access, whiteList: e.target.value.split("\n") } })} />
                  </div>
                  <div className="field">
                    <label htmlFor="acc-black">仓库黑名单</label>
                    <textarea id="acc-black" rows={5} className="mono" value={(lists.access.blackList || []).join("\n")} onChange={(e) => setLists({ ...lists, access: { ...lists.access, blackList: e.target.value.split("\n") } })} />
                  </div>
                </div>
              </fieldset>

              {Object.keys(status.ddns || {}).length > 0 && (
                <div className="text-xs mono space-y-1" style={{ color: "var(--muted)" }}>
                  {Object.entries(status.ddns || {}).map(([name, ips]) => (
                    <div key={name}>{name} → {ips.length ? ips.join(", ") : "未解析"}</div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!listsDirty || locked}
                  onClick={() => {
                    const clean = (v: Config["access"]) => ({
                      whiteList: (v.whiteList || []).map((x) => x.trim()).filter(Boolean),
                      blackList: (v.blackList || []).map((x) => x.trim()).filter(Boolean),
                    });
                    if (lists.security.allowOnly && !clean(lists.security).whiteList.length) {
                      toast.error("仅白名单模式下白名单不能为空");
                      return;
                    }
                    savePatch({ security: { ...clean(lists.security), allowOnly: !!lists.security.allowOnly }, access: clean(lists.access) });
                  }}
                >
                  保存
                </button>
                {listsDirty && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLists({ security: cfg.security, access: cfg.access })}>还原</button>}
              </div>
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
                  toast.success("校验通过");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "校验未通过", { duration: 7000 });
                  throw e;
                }
              }}
              onSave={async (body) => { await commit(body); }}
            />
          )}

          {page === 5 && (
            <HistoryView history={snapshots} source={source} readonly={!status.managed} stale={stale || !status.diskMatches} onRollback={(id) => commit(undefined, id)} />
          )}

          {page === 6 && (
            <div className="max-w-2xl space-y-6">
              <dl className="info-clean-list">
                <div><dt>版本</dt><dd className="mono">{status.version}</dd></div>
                <div><dt>管理模式</dt><dd>{status.managed ? "可写" : "只读"}</dd></div>
                <div><dt>配置修订</dt><dd className="mono">r{status.revision} · schema v{status.schema}</dd></div>
              </dl>
              <TotpSettings enabled={state.totpEnabled} onChanged={refresh} />
            </div>
          )}
        </main>
      </div>

      <dialog
        ref={cmdDialogRef}
        className="cmd-palette-dialog"
        aria-label="搜索页面"
        onCancel={(e) => { e.preventDefault(); setCmdOpen(false); }}
        onClose={() => setCmdOpen(false)}
        onClick={(e) => { if (e.target === e.currentTarget) setCmdOpen(false); }}
      >
        <Command label="搜索页面" loop>
          <div className="cmd-input-row">
            <Search size={16} />
            <Command.Input placeholder="跳转到…" autoFocus />
          </div>
          <Command.List className="cmd-list">
            <Command.Empty className="cmd-empty">无匹配页面</Command.Empty>
            {pageItems.map((item, i) => (
              <Command.Item key={item.id} value={item.name} className="cmd-item" onSelect={() => go(i)}>
                <item.icon size={15} />
                <span>{item.name}</span>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </dialog>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title || ""}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        busy={busy}
        onClose={() => !busy && setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try { await confirm.run(); setConfirm(null); } catch {}
        }}
      >
        <p className="text-sm m-0" style={{ color: "var(--muted)" }}>{confirm?.body}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingNav !== null}
        title="放弃未保存的修改？"
        confirmLabel="放弃"
        danger
        onClose={() => setPendingNav(null)}
        onConfirm={async () => {
          const t = pendingNav;
          setPendingNav(null);
          if (typeof t === "number") go(t, true);
          else await refreshNow(true);
        }}
      >
        <p className="text-sm m-0" style={{ color: "var(--muted)" }}>当前页面有尚未保存的更改。</p>
      </ConfirmDialog>

    </div>
  );
}

function App() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setState(await load());
    setError("");
  }, []);

  useEffect(() => {
    const expire = () => { setState(null); setError(""); setLoading(false); };
    window.addEventListener("expired", expire);
    refresh().catch((e) => {
      const msg = String(e?.message || e || "");
      if (msg.includes("会话已过期") || msg.includes("401")) setState(null);
      else setError(msg || "连接失败");
    }).finally(() => setLoading(false));
    return () => window.removeEventListener("expired", expire);
  }, [refresh]);

  useEffect(() => {
    const toggle = () => setDark((d) => !d);
    window.addEventListener("toggle-theme", toggle);
    return () => window.removeEventListener("toggle-theme", toggle);
  }, []);


  useEffect(() => {
    localStorage.setItem("theme", dark ? "dark" : "light");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  return (
    <>
      {state ? (
        <Dashboard state={state} refresh={refresh} />
      ) : loading ? (
        <div className="min-h-screen grid place-items-center text-sm" style={{ color: "var(--muted)" }}>加载中…</div>
      ) : error ? (
        <div className="min-h-screen grid place-items-center p-6">
          <div className="text-center space-y-4">
            <p className="text-sm m-0">{error}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setLoading(true); setError(""); refresh().catch((e) => setError(String(e?.message || e))).finally(() => setLoading(false)); }}>重试</button>
          </div>
        </div>
      ) : (
        <Login initialError={new URLSearchParams(location.search).has("failed")} />
      )}
      <Toaster position="bottom-right" closeButton theme={dark ? "dark" : "light"} toastOptions={{ classNames: { toast: "rf-toast" } }} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
