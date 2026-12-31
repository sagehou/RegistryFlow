import { useEffect, useId, useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck, ShieldOff, Smartphone, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { OTPInput } from "input-otp";
import { api, apiForm } from "./api";
import { Modal } from "./Modal";

function groupSecret(secret: string) {
  return (secret.match(/.{1,4}/g) || []).join(" ");
}

function OtpField({ id, value, onChange, disabled, label }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  return (
    <OTPInput
      id={id}
      maxLength={6}
      value={value}
      onChange={onChange}
      onComplete={(code) => onChange(code)}
      inputMode="numeric"
      autoComplete="one-time-code"
      pasteTransformer={(text: string) => text.replace(/\D/g, "")}
      disabled={disabled}
      containerClassName="otp-container"
      aria-label={label}
      render={({ slots }) => (
        <div className="otp-slots" aria-label={`6 位动态验证码，已输入 ${value.length} 位`}>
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

export function TotpSettings({ enabled, onChanged }: { enabled: boolean; onChanged: () => Promise<void> }) {
  const baseId = useId();
  const [serverEnabled, setServerEnabled] = useState(enabled);
  const [open, setOpen] = useState<"enable" | "disable" | null>(null);
  const [secret, setSecret] = useState("");
  const [uri, setUri] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");

  useEffect(() => setServerEnabled(enabled), [enabled]);

  async function startEnroll() {
    setBusy(true);
    setError("");
    try {
      const r = await apiForm("totp/enroll", {});
      const data = (await r.json()) as { secret: string; uri: string };
      setSecret(data.secret);
      setUri(data.uri);
      setOtp("");
      setOpen("enable");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "无法开始绑定");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnable() {
    if (otp.length !== 6) return;
    setBusy(true);
    setError("");
    try {
      await apiForm("totp/activate", { code: otp });
      setOpen(null);
      setOtp("");
      setServerEnabled(true);
      await onChanged();
      toast.success("两步验证已开启，下次登录将要求输入动态码");
    } catch (e) {
      setError(e instanceof Error ? e.message : "验证失败");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDisable() {
    if (otp.length !== 6 || !password) return;
    setBusy(true);
    setError("");
    try {
      await apiForm("totp/disable", { password, code: otp });
      setOpen(null);
      setOtp("");
      setPassword("");
      setServerEnabled(false);
      await onChanged();
      toast.success("两步验证已关闭，其他会话已注销");
    } catch (e) {
      setError(e instanceof Error ? e.message : "关闭失败");
    } finally {
      setBusy(false);
    }
  }

  async function copyValue(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? "" : c)), 1600);
    } catch {
      toast.error("剪贴板不可用，请手动选择复制");
    }
  }

  return (
    <>
      <section className="card" aria-labelledby={`${baseId}-title`}>
        <div className="card-head">
          <div>
            <h2 id={`${baseId}-title`}>两步验证（TOTP）</h2>
            <p className="muted-text">兼容 Google Authenticator、1Password、Bitwarden 等标准验证器（RFC 6238）。</p>
          </div>
          <span className={`status-tag ${serverEnabled ? "is-on" : "is-muted"}`}>
            {serverEnabled ? <ShieldCheck size={12} /> : null}
            {serverEnabled ? "已开启" : "未开启"}
          </span>
        </div>

        <div className="totp-body">
          <div className="totp-row">
            <div className="totp-icon-wrap">
              {serverEnabled ? <Smartphone size={22} /> : <KeyRound size={22} />}
            </div>
            <div className="totp-copy">
              <strong>{serverEnabled ? "登录需要密码 + 6 位动态验证码" : "为管理员账户增加第二层保护"}</strong>
              <p>
                {serverEnabled
                  ? "密钥独立保存在服务器上的 admin-totp.json（0600 权限），不受配置回滚或热加载影响。已使用的验证码不可重放。"
                  : "开启后，密码正确后还需输入验证器上的 6 位动态码才能进入后台。密钥只保存在服务器端，不写进 TOML 配置。"}
              </p>
            </div>
            {serverEnabled ? (
              <button type="button" className="btn btn-secondary" onClick={() => { setOtp(""); setPassword(""); setError(""); setOpen("disable"); }}>
                <ShieldOff size={14} /> 关闭两步验证
              </button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={startEnroll}>
                <KeyRound size={14} /> {busy ? "生成中…" : "开启两步验证"}
              </button>
            )}
          </div>

          {serverEnabled && (
            <div className="callout callout-info">
              <TriangleAlert size={15} />
              <p>请勿把密钥文件加入公开分享或截图。若丢失验证器，可在服务器上停止容器后删除配置目录下的 <code>admin-totp.json</code>（或由 <code>ADMIN_TOTP_FILE</code> 指定的文件），再重建容器恢复密码登录。</p>
            </div>
          )}
        </div>
      </section>

      <Modal
        open={open === "enable"}
        onClose={() => !busy && setOpen(null)}
        title="绑定身份验证器"
        description="用身份验证器 App 扫描下方二维码，再输入它生成的 6 位动态码完成绑定。"
        dismissable={!busy}
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setOpen(null)}>取消</button>
            <button type="button" className="btn btn-primary" disabled={busy || otp.length !== 6} onClick={confirmEnable}>
              {busy ? "正在验证…" : "验证并开启"}
            </button>
          </>
        }
      >
        <div className="totp-enroll-body">
          <div className="qr-bind-layout">
            <div className="qr-card">
              <QRCodeSVG
                value={uri}
                size={200}
                level="M"
                bgColor="#ffffff"
                fgColor="#161c18"
                marginSize={3}
                title="RegistryFlow 两步验证绑定二维码"
              />
            </div>
            <ol className="qr-steps">
              <li>
                <strong>扫码添加</strong>
                <p>打开 Google Authenticator、1Password 或系统相机扫描二维码，自动填入 RegistryFlow 密钥。</p>
              </li>
              <li>
                <strong>输入 6 位动态码</strong>
                <p>添加完成后把验证器显示的当前 6 位数字填在右侧，点击「验证并开启」。</p>
              </li>
            </ol>
          </div>

          <div className="otp-center qr-otp-block">
            <OtpField id={`${baseId}-enroll-otp`} value={otp} onChange={setOtp} disabled={busy} label="输入验证器的 6 位动态码" />
          </div>
          {error && <p className="status-banner error" role="alert">{error}</p>}

          <details className="manual-key-disclosure">
            <summary>无法扫码？手动输入密钥</summary>
            <div className="manual-key-body">
              <p className="mono manual-key-text">{groupSecret(secret)}</p>
              <div className="chip-row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyValue(secret, "secret")}>
                  {copied === "secret" ? <Check size={13} /> : <Copy size={13} />}
                  {copied === "secret" ? "已复制密钥" : "复制密钥"}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyValue(uri, "uri")}>
                  {copied === "uri" ? <Check size={13} /> : <Copy size={13} />}
                  {copied === "uri" ? "已复制链接" : "复制 otpauth:// 链接"}
                </button>
              </div>
            </div>
          </details>
        </div>
      </Modal>

      <Modal
        open={open === "disable"}
        onClose={() => !busy && setOpen(null)}
        title="关闭两步验证？"
        description="关闭后只需密码即可登录后台，其余已登录会话将同时被注销。"
        dismissable={!busy}
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setOpen(null)}>保留两步验证</button>
            <button type="button" className="btn btn-danger" disabled={busy || otp.length !== 6 || !password} onClick={confirmDisable}>
              {busy ? "正在关闭…" : "确认关闭"}
            </button>
          </>
        }
      >
        <div className="stack-md">
          <div className="field">
            <label htmlFor={`${baseId}-disable-pw`}>当前管理密码</label>
            <input
              id={`${baseId}-disable-pw`}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="field otp-center">
            <span className="field-label">当前 6 位动态验证码</span>
            <OtpField id={`${baseId}-disable-otp`} value={otp} onChange={setOtp} disabled={busy} label="输入 6 位动态验证码" />
          </div>
          {error && <p className="status-banner error" role="alert">{error}</p>}
        </div>
      </Modal>
      <span className="visually-hidden" aria-live="polite">{copied ? "已复制到剪贴板" : ""}</span>
    </>
  );
}
