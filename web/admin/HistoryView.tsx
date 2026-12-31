import { useEffect, useMemo, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { zhCN } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { useFloating, offset, flip, shift, autoUpdate, FloatingPortal } from "@floating-ui/react";
import { CalendarDays, RotateCcw, X } from "lucide-react";
import { api, type Snapshot } from "./api";
import { ConfirmDialog, Modal } from "./Modal";
import { toast } from "sonner";

type DiffLine = { type: "same" | "add" | "del"; text: string };

function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n"), b = after.split("\n");
  if (a.length * b.length > 900000) return b.map((text) => ({ type: "same", text }));
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const lines: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { lines.push({ type: "same", text: a[i]! }); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { lines.push({ type: "del", text: a[i]! }); i++; }
    else { lines.push({ type: "add", text: b[j]! }); j++; }
  }
  while (i < m) lines.push({ type: "del", text: a[i++]! });
  while (j < n) lines.push({ type: "add", text: b[j++]! });
  return lines;
}

export function HistoryView({ history, source, readonly, stale, onRollback }: { history: Snapshot[]; source: string; readonly: boolean; stale: boolean; onRollback: (id: string) => Promise<void> }) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [date, setDate] = useState<Date>();
  const [calOpen, setCalOpen] = useState(false);
  const [previewId, setPreviewId] = useState("");
  const [preview, setPreview] = useState("");
  const [diffMode, setDiffMode] = useState(true);
  const [rollbackTarget, setRollbackTarget] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);

  const { refs, floatingStyles } = useFloating({
    open: calOpen, onOpenChange: setCalOpen,
    middleware: [offset(8), flip(), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate, placement: "bottom-start",
  });

  useEffect(() => {
    if (!calOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (refs.floating.current?.contains(t) || anchorRef.current?.contains(t)) return;
      setCalOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [calOpen, refs.floating]);

  const filtered = useMemo(() => history.filter((h) => !date || new Date(h.archived).toDateString() === date.toDateString()), [history, date]);
  const lines = useMemo(() => (preview ? diffLines(source, preview) : []), [preview, source]);

  async function openPreview(h: Snapshot) {
    setPreviewId(h.id); setPreview("");
    try { setPreview(await (await api("history/" + encodeURIComponent(h.id))).text()); }
    catch (e) { toast.error(e instanceof Error ? e.message : "读取失败"); setPreviewId(""); }
  }

  return (
    <div>
      <div className="toolbar">
        <div ref={anchorRef} className="flex items-center gap-2">
          <button type="button" className={`btn btn-secondary btn-sm ${date ? "btn-primary" : ""}`} onClick={() => setCalOpen(!calOpen)}>
            <CalendarDays size={13} />
            {date ? date.toLocaleDateString("zh-CN") : "按日期筛选"}
          </button>
          {date && <button type="button" className="icon-btn sm" aria-label="清除日期" onClick={() => setDate(undefined)}><X size={13} /></button>}
          {calOpen && (
            <FloatingPortal>
              <div ref={refs.setFloating} style={floatingStyles} className="calendar-popover">
                <DayPicker locale={zhCN} mode="single" selected={date} onSelect={(d) => { setDate(d); setCalOpen(false); }} />
              </div>
            </FloatingPortal>
          )}
        </div>
      </div>

      <div className="card">
        {!filtered.length ? (
          <p className="py-16 text-center text-sm muted m-0">{readonly ? "只读模式下无历史记录" : "暂无历史快照"}</p>
        ) : filtered.map((h) => (
          <div key={h.id} className="history-row">
            <div className="min-w-0">
              <div className="history-date">{new Date(h.archived).toLocaleString("zh-CN")}</div>
              <div className="history-meta">{h.source === "rollback" ? "回滚生成" : h.source} · {h.id.slice(0, 16)}…</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPreview(h)}>查看</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={readonly || stale} onClick={() => setRollbackTarget(h)}>
                <RotateCcw size={12} /> 回滚
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={!!previewId} onClose={() => setPreviewId("")} title="配置快照" wide
        footer={<button type="button" className="btn btn-secondary" onClick={() => setPreviewId("")}>关闭</button>}>
        <div className="segmented">
          <button type="button" className={diffMode ? "active" : ""} onClick={() => setDiffMode(true)}>差异对比</button>
          <button type="button" className={!diffMode ? "active" : ""} onClick={() => setDiffMode(false)}>完整文件</button>
        </div>
        <div className="diff-viewer" tabIndex={0}>
          {!preview ? <p className="p-4 text-xs opacity-60">加载中…</p> : diffMode
            ? lines.map((l, i) => <div key={i} className={`diff-line ${l.type}`}><span className="diff-sign">{l.type === "add" ? "+" : l.type === "del" ? "−" : " "}</span><pre>{l.text || " "}</pre></div>)
            : preview.split("\n").map((line, i) => <div key={i} className="diff-line"><span className="diff-ln mono">{i + 1}</span><pre>{line || " "}</pre></div>)}
        </div>
      </Modal>

      <ConfirmDialog open={!!rollbackTarget} onClose={() => !busy && setRollbackTarget(null)} title="回滚到此快照？" confirmLabel="确认回滚" danger busy={busy}
        onConfirm={async () => {
          if (!rollbackTarget) return;
          setBusy(true);
          try { await onRollback(rollbackTarget.id); setRollbackTarget(null); } finally { setBusy(false); }
        }}>
        {rollbackTarget && <p className="text-sm muted m-0">将恢复 {new Date(rollbackTarget.archived).toLocaleString("zh-CN")} 的配置并立即热加载。</p>}
      </ConfirmDialog>
    </div>
  );
}
