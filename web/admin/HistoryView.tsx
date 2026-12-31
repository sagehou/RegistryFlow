import { useEffect, useMemo, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { zhCN } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { useFloating, offset, flip, shift, autoUpdate, FloatingPortal } from "@floating-ui/react";
import { OTPInput } from "input-otp";
import {
  CalendarDays,
  Clock3,
  Eye,
  History as HistoryIcon,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { api, type Snapshot } from "./api";
import { Modal } from "./Modal";
import { toast } from "sonner";

function confirmCodeFor(id: string) {
  let hash = 17;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 1000000;
  return String(hash).padStart(6, "0");
}

function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

type DiffLine = { type: "same" | "add" | "del"; text: string };

function diffLines(before: string, after: string): { lines: DiffLine[]; added: number; removed: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  // Keep memory bounded for very large documents
  if (a.length * b.length > 900000) {
    return {
      lines: b.map((text) => ({ type: "same", text })),
      added: 0,
      removed: 0,
    };
  }
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: "same", text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      lines.push({ type: "del", text: a[i]! });
      removed++;
      i++;
    } else {
      lines.push({ type: "add", text: b[j]! });
      added++;
      j++;
    }
  }
  while (i < m) lines.push({ type: "del", text: a[i++]! }), removed++;
  while (j < n) lines.push({ type: "add", text: b[j++]! }), added++;
  return { lines, added, removed };
}

export function HistoryView({
  history,
  source,
  readonly,
  stale,
  onRollback,
}: {
  history: Snapshot[];
  source: string;
  readonly: boolean;
  stale: boolean;
  onRollback: (id: string) => Promise<void>;
}) {
  const calendarAnchorRef = useRef<HTMLDivElement | null>(null);
  const [date, setDate] = useState<Date>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [preview, setPreview] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [diffMode, setDiffMode] = useState(true);
  const [rollbackTarget, setRollbackTarget] = useState<Snapshot | null>(null);
  const [otpValue, setOtp] = useState("");
  const [busy, setBusy] = useState(false);

  const { refs, floatingStyles } = useFloating({
    open: calendarOpen,
    onOpenChange: setCalendarOpen,
    middleware: [offset(8), flip(), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
    placement: "bottom-start",
  });

  useEffect(() => {
    if (!calendarOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (refs.floating.current?.contains(target) || calendarAnchorRef.current?.contains(target)) return;
      setCalendarOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCalendarOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [calendarOpen, refs.floating]);


  const filtered = useMemo(
    () =>
      history.filter((h) => {
        if (date && new Date(h.archived).toDateString() !== date.toDateString()) return false;
        if (query.trim() && !h.source.toLowerCase().includes(query.trim().toLowerCase())) return false;
        return true;
      }),
    [history, date, query],
  );

  const previewDiff = useMemo(
    () => (preview ? diffLines(source, preview) : { lines: [] as DiffLine[], added: 0, removed: 0 }),
    [preview, source],
  );

  async function openPreview(h: Snapshot) {
    setPreviewId(h.id);
    setPreview("");
    setPreviewLoading(true);
    try {
      const text = await (await api("history/" + encodeURIComponent(h.id))).text();
      setPreview(text);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "读取快照失败");
      setPreviewId("");
    } finally {
      setPreviewLoading(false);
    }
  }

  const targetCode = rollbackTarget ? confirmCodeFor(rollbackTarget.id) : "";

  return (
    <div className="stack-lg">
      <section className="card">
        <div className="card-head">
          <div>
            <h2>历史快照</h2>
            <p className="muted-text">每次替换生效配置前自动保存，最多保留最近 10 份有效版本。</p>
          </div>
          <span className="count-pill mono">{history.length} 份</span>
        </div>

        {stale && (
          <div className="inline-alert callout-warning" role="alert">
            <ShieldAlert size={16} />
            <span>配置已发生外部变更或连接不稳定，暂不可执行回滚。</span>
          </div>
        )}

        {history.length > 0 && (
          <div className="history-toolbar">
            <div className="calendar-anchor" ref={calendarAnchorRef}>
              <button
                ref={refs.setReference}
                type="button"
                className={`btn btn-secondary btn-sm ${date ? "is-active" : ""}`}
                aria-expanded={calendarOpen}
                onClick={() => setCalendarOpen(!calendarOpen)}
              >
                <CalendarDays size={14} />
                {date
                  ? date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" })
                  : "按归档日期筛选"}
              </button>
              {date && (
                <button type="button" className="icon-btn small" aria-label="清除日期筛选" onClick={() => setDate(undefined)}>
                  <X size={14} />
                </button>
              )}
              {calendarOpen && (
                <FloatingPortal>
                  <div ref={refs.setFloating} style={floatingStyles} className="calendar-popover">
                    <DayPicker
                      locale={zhCN}
                      mode="single"
                      selected={date}
                      onSelect={(d) => {
                        setDate(d);
                        setCalendarOpen(false);
                      }}
                    />
                  </div>
                </FloatingPortal>
              )}
            </div>
            <div className="search-field slim">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选来源（api / rollback）…"
                aria-label="筛选快照来源"
              />
            </div>
          </div>
        )}

        {!history.length ? (
          <div className="empty-state-rich">
            <HistoryIcon size={28} />
            <h3>{readonly ? "只读模式不提供历史快照" : "还没有历史版本"}</h3>
            <p>{readonly ? "启用 managed 管理模式后，被替换的配置会自动归档到这里。" : "当首次通过后台修改并保存配置后，原版本会自动保存在这里。"}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-table">没有符合筛选条件的快照。</div>
        ) : (
          <ul className="snapshot-list">
            {filtered.map((h, index) => {
              const fullDate = new Date(h.archived);
              const sameDay = fullDate.toDateString() === new Date().toDateString();
              return (
                <li key={h.id} className="snapshot-row">
                  <div className="snapshot-node" aria-hidden="true">
                    <span className={index === 0 && !date ? "latest-dot" : ""} />
                  </div>
                  <div className="snapshot-main">
                    <div className="snapshot-title">
                      <strong>{sameDay ? `今天 ${fullDate.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : formatTime(h.archived)}</strong>
                      <span className={`source-badge ${h.source === "rollback" ? "is-rollback" : ""}`}>
                        {h.source === "rollback" ? "回滚生成" : "配置替换"}
                      </span>
                    </div>
                    <div className="snapshot-meta mono">
                      <Clock3 size={11} />
                      <span>{formatTime(h.archived)}</span>
                      <span className="meta-sep">·</span>
                      <span title={h.id}>{h.id.slice(0, 18)}{h.id.length > 18 ? "…" : ""}</span>
                    </div>
                  </div>
                  <div className="snapshot-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPreview(h)}>
                      <Eye size={13} /> 查看与对比
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={readonly || stale}
                      onClick={() => {
                        setOtp("");
                        setRollbackTarget(h);
                      }}
                    >
                      <RotateCcw size={13} /> 回滚
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal
        open={!!previewId}
        onClose={() => setPreviewId("")}
        title="配置快照预览"
        description={previewId ? `快照 ${previewId}` : undefined}
        wide
        footer={
          <button type="button" className="btn btn-secondary" onClick={() => setPreviewId("")}>关闭</button>
        }
      >
        <div className="preview-toolbar">
          <div className="segmented small">
            <button type="button" className={diffMode ? "active" : ""} onClick={() => setDiffMode(true)}>
              差异对比（+{previewDiff.added} 恢复行 / −{previewDiff.removed} 当前独有行）
            </button>
            <button type="button" className={!diffMode ? "active" : ""} onClick={() => setDiffMode(false)}>完整快照</button>
          </div>
          <span className="field-hint">{diffMode ? "− 当前行（回滚后移除） · + 快照行（回滚后恢复）" : "快照文件原始内容"}</span>
        </div>
        {previewLoading ? (
          <div className="empty-table">正在读取快照…</div>
        ) : (
          <div className="diff-viewer" role="region" aria-label="快照配置内容" tabIndex={0}>
            {diffMode
              ? previewDiff.lines
                  .slice(0, 1200)
                  .map((l, idx) => (
                    <div key={idx} className={`diff-line ${l.type}`}>
                      <span className="diff-sign">{l.type === "add" ? "+" : l.type === "del" ? "−" : " "}</span>
                      <pre>{l.text || " "}</pre>
                    </div>
                  ))
              : preview.split("\n").map((line, idx) => (
                  <div key={idx} className="diff-line"><span className="diff-ln mono">{idx + 1}</span><pre>{line || " "}</pre></div>
                ))}
            {diffMode && previewDiff.added === 0 && previewDiff.removed === 0 && (
              <p className="empty-table">这份快照与当前生效文件内容完全一致。</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!rollbackTarget}
        onClose={() => !busy && setRollbackTarget(null)}
        title="确认回滚到此快照"
        description="回滚会立即替换当前生效配置并触发一次热加载。"
        dismissable={!busy}
        footer={
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setRollbackTarget(null)}>取消</button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || otpValue !== targetCode}
              onClick={async () => {
                if (!rollbackTarget) return;
                setBusy(true);
                try {
                  await onRollback(rollbackTarget.id);
                  setRollbackTarget(null);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "正在回滚…" : "执行回滚"}
            </button>
          </>
        }
      >
        {rollbackTarget && (
          <div className="rollback-confirm">
            <div className="callout callout-warning">
              <ShieldAlert size={16} />
              <p>此快照归档于 {formatTime(rollbackTarget.archived)}。读取快照时代理密码会自动脱敏，回滚后将沿用当前生效配置中的上游代理凭据。</p>
            </div>
            <div className="otp-prompt">
              <div className="otp-label-row">
                <label htmlFor={`otp-${rollbackTarget.id}`}>输入下方确认码以继续</label>
                <span className="otp-code-display mono" aria-hidden="true">{targetCode}</span>
              </div>
              <OTPInput
                id={`otp-${rollbackTarget.id}`}
                maxLength={6}
                value={otpValue}
                onChange={setOtp}
                inputMode="numeric"
                autoFocus
                disabled={busy}
                containerClassName="otp-container"
                render={({ slots }) => (
                  <div className="otp-slots" aria-label={`6 位确认码输入，当前已输入 ${otpValue.length} 位`}>
                    {slots.map((slot, idx) => (
                      <div key={idx} className={`otp-slot ${slot.isActive ? "is-active" : ""}`}>
                        {slot.char}
                        {slot.isActive && <span className="otp-caret" aria-hidden="true" />}
                      </div>
                    ))}
                  </div>
                )}
              />
              <p className="field-hint">提示：这是本地防误触确认码，并非验证码短信。</p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
