import { useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { parse } from "smol-toml";
import { Download, RotateCcw, ShieldCheck, Upload } from "lucide-react";
import { Modal } from "./Modal";

export function ConfigEditor({ source, text, onChange, locked, readonly, busy, onValidate, onSave }: {
  source: string; text: string; onChange: (next: string) => void;
  locked: boolean; readonly: boolean; busy: boolean;
  onValidate: (body: string) => Promise<void>; onSave: (body: string) => Promise<void>;
}) {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dirty = text !== source;
  const lines = useMemo(() => text.split("\n"), [text]);

  const syntaxError = useMemo(() => {
    try { parse(text); return ""; } catch (e) { return e instanceof Error ? e.message : "TOML 格式错误"; }
  }, [text]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    multiple: false,
    maxSize: 1024 * 1024,
    accept: { "application/toml": [".toml"] },
    noClick: true,
    noKeyboard: true,
    onDropAccepted: async (files) => {
      if (files[0]) onChange(await files[0].text());
    },
  });

  function downloadCopy() {
    const blob = new Blob([text], { type: "application/toml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.toml";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="panel-toolbar justify-end">
        <div className="flex items-center gap-2 flex-wrap">
          <label className="btn btn-secondary btn-sm cursor-pointer">
            <Upload size={13} /> 导入
            <input type="file" accept=".toml" className="visually-hidden" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) onChange(await f.text());
              e.target.value = "";
            }} />
          </label>
          <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCopy}><Download size={13} /> 下载副本</button>
          {dirty && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(source)} disabled={busy}><RotateCcw size={13} /> 还原</button>}
        </div>
      </div>

      <div {...getRootProps()} className={`code-editor-shell relative ${isDragActive ? "is-dragging" : ""}`} onClick={(e) => e.stopPropagation()}>
        <input {...getInputProps()} />
        <div className="code-gutter mono" ref={gutterRef} aria-hidden="true">{lines.map((_, i) => <div key={i}>{i + 1}</div>)}</div>
        <textarea
          className="code-textarea mono"
          aria-label="TOML 配置文件"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
          onKeyDown={(e) => {
            if (e.key === "Tab" && !e.shiftKey) {
              e.preventDefault();
              const el = e.currentTarget;
              const start = el.selectionStart;
              onChange(text.slice(0, start) + "  " + text.slice(el.selectionEnd));
              requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2; });
            }
          }}
        />
        {isDragActive && <div className="drop-overlay">松开载入 .toml</div>}
      </div>

      {syntaxError && <p className="inline-error mt-2" role="status">{syntaxError}</p>}

      <div className="form-actions mt-4 gap-2 flex items-center">
        <button type="button" className="btn btn-secondary" disabled={busy || !!syntaxError} onClick={() => onValidate(text).catch(() => {})}>
          <ShieldCheck size={14} /> 校验
        </button>
        <button type="button" className="btn btn-primary" disabled={readonly || locked || busy || !dirty || !!syntaxError} onClick={() => setConfirmOpen(true)}>
          保存并应用
        </button>
      </div>

      <Modal open={confirmOpen} onClose={() => !busy && setConfirmOpen(false)} title="应用配置更改？"
        footer={<>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>取消</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => { await onSave(text); setConfirmOpen(false); }}>{busy ? "应用中…" : "确认应用"}</button>
        </>}>
        <p className="text-sm m-0" style={{ color: "var(--muted)" }}>配置会立即热加载生效。监听地址或端口变更需要重启容器后生效。</p>
      </Modal>
    </section>
  );
}
