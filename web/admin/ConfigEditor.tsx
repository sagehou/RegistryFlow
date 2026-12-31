import { useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { parse } from "smol-toml";
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileUp,
  RotateCcw,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";

export function ConfigEditor({
  source,
  text,
  onChange,
  locked,
  readonly,
  busy,
  onValidate,
  onSave,
}: {
  source: string;
  text: string;
  onChange: (next: string) => void;
  locked: boolean;
  readonly: boolean;
  busy: boolean;
  onValidate: (body: string) => Promise<void>;
  onSave: (body: string) => Promise<void>;
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [fileName, setFileName] = useState("");
  const [validatedText, setValidatedText] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const dirty = text !== source;
  const lines = useMemo(() => text.split("\n"), [text]);
  const bytes = useMemo(() => new TextEncoder().encode(text).length, [text]);

  const localSyntax = useMemo(() => {
    try {
      parse(text);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "TOML 语法错误";
    }
  }, [text]);

  const changedSections = useMemo(() => {
    if (!dirty) return [];
    try {
      const oldDoc = parse(source) as Record<string, unknown>;
      const newDoc = parse(text) as Record<string, unknown>;
      const keys = [...new Set([...Object.keys(oldDoc), ...Object.keys(newDoc)])];
      return keys.filter((k) => JSON.stringify(oldDoc[k]) !== JSON.stringify(newDoc[k]));
    } catch {
      return [];
    }
  }, [source, text, dirty]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    multiple: false,
    maxSize: 1024 * 1024,
    accept: { "application/toml": [".toml"] },
    noClick: true,
    noKeyboard: true,
    onDropAccepted: async (files) => {
      const file = files[0];
      if (!file) return;
      onChange(await file.text());
      setFileName(file.name);
      setValidatedText(null);
    },
  });

  function downloadDraft() {
    const blob = new Blob([text], { type: "application/toml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName || "config.toml";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack-lg">
      <section className="card config-card">
        <div className="card-head">
          <div>
            <h2>TOML 配置文档</h2>
            <p className="muted-text">直接编辑运行中的配置文件。建议先执行校验，确认无误后再应用。</p>
          </div>
          <div className="config-status-badges">
            {localSyntax ? (
              <span className="status-tag is-danger">语法错误</span>
            ) : validatedText === text ? (
              <span className="status-tag is-on"><CheckCircle2 size={12} /> 后端校验通过</span>
            ) : null}
            <span className={`status-tag ${dirty ? "is-warn" : "is-muted"}`}>{dirty ? "有未保存修改" : "与运行版本一致"}</span>
          </div>
        </div>

        <div
          {...getRootProps()}
          className={`dropzone-strip ${isDragActive ? "is-dragging" : ""}`}
          onClick={(e) => e.stopPropagation()}
        >
          <input {...getInputProps()} />
          <div className="dropzone-info">
            <UploadCloud size={19} />
            <div>
              <strong>{isDragActive ? "松开以载入 TOML 文件" : fileName ? `已导入 ${fileName}` : "导入本地 .toml 文件预览"}</strong>
              <span>最大 1 MiB，仅载入到编辑器，不会立即写入服务</span>
            </div>
          </div>
          <div className="dropzone-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => open()}>
              <FileUp size={13} /> 选择文件
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={downloadDraft}>
              <Download size={13} /> 导出副本
            </button>
            {dirty && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { onChange(source); setValidatedText(null); setFileName(""); }}>
                <RotateCcw size={13} /> 还原
              </button>
            )}
          </div>
        </div>

        {localSyntax && (
          <div className="inline-alert callout-warning" role="status">
            <FileCode2 size={15} />
            <span>TOML 语法提示：{localSyntax}</span>
          </div>
        )}

        <div className="code-editor-shell">
          <div className="code-gutter mono" ref={gutterRef} aria-hidden="true">
            {lines.map((_, i) => <div key={i}>{i + 1}</div>)}
          </div>
          <textarea
            ref={textareaRef}
            className="code-textarea mono"
            aria-label="TOML 配置文件编辑器"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              onChange(e.target.value);
              setValidatedText(null);
            }}
            onScroll={(e) => {
              if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab" && !e.shiftKey) {
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                const next = text.slice(0, start) + "  " + text.slice(end);
                onChange(next);
                requestAnimationFrame(() => {
                  el.selectionStart = el.selectionEnd = start + 2;
                });
              }
            }}
          />
        </div>

        <div className="config-footer-bar">
          <div className="editor-metrics mono">
            <span>{lines.length} 行</span>
            <span>{(bytes / 1024).toFixed(1)} KiB</span>
            <span>schema v2</span>
          </div>
          <div className="footer-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || !!localSyntax}
              onClick={async () => {
                await onValidate(text);
                setValidatedText(text);
              }}
            >
              <ShieldCheck size={15} /> 校验配置
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={readonly || locked || busy || !dirty || !!localSyntax}
              onClick={() => setConfirmOpen(true)}
            >
              保存并应用
            </button>
          </div>
        </div>
      </section>

      {confirmOpen && (
        <div className="visually-hidden">确认弹窗打开</div>
      )}
      <ConfigSaveModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        changedSections={changedSections}
        busy={busy}
        onConfirm={async () => {
          await onSave(text);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}

import { Modal } from "./Modal";

function ConfigSaveModal({
  open,
  onClose,
  changedSections,
  busy,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  changedSections: string[];
  busy: boolean;
  onConfirm: () => Promise<void>;
}) {
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title="应用配置更改？"
      description="服务端会先完整校验文档，通过后原子替换并触发热加载。"
      dismissable={!busy}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>再检查一下</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? "正在应用…" : "确认保存并应用"}
          </button>
        </>
      }
    >
      <div className="stack-md">
        <div className="field">
          <span className="field-label">本次变更涉及的顶层配置段</span>
          <div className="chip-row">
            {changedSections.length ? changedSections.map((s) => <span key={s} className="chip mono">{s}</span>) : <span className="muted-text">无结构化差异</span>}
          </div>
        </div>
        <div className="callout callout-info">
          <p>若变更包含 server.host、server.port 或 enableH2C，后端会返回 restart_required，此类监听参数需要重启服务进程生效。回滚历史版本可在「变更历史」中随时执行。</p>
        </div>
      </div>
    </Modal>
  );
}
