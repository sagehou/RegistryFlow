import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dismissable?: boolean;
};

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
  dismissable = true,
}: ModalProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutside = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      if (dialog?.open) dialog.close();
      setMounted(false);
      setClosing(false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!mounted) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, [mounted]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      if (dismissable) onCloseRef.current();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [dismissable, mounted]);

  if (!mounted) return null;

  const isOutside = (e: PointerEvent) => {
    const r = dialogRef.current?.getBoundingClientRect();
    if (!r) return false;
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={`rf-dialog ${wide ? "rf-dialog-wide" : ""} ${closing ? "is-closing" : ""}`}
      {...({ closedby: dismissable ? "any" : "closerequest" } as Record<string, string>)}
      onPointerDown={(e) => {
        if (dismissable) pressedOutside.current = isOutside(e.nativeEvent);
      }}
      onPointerUp={(e) => {
        if (dismissable && pressedOutside.current && isOutside(e.nativeEvent)) {
          pressedOutside.current = false;
          onClose();
        }
      }}
    >
      <div className="dialog-card">
        <header className="dialog-header">
          <div className="dialog-title-block">
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descId}>{description}</p>}
          </div>
          {dismissable && (
            <button type="button" className="icon-btn" aria-label="关闭对话框" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-footer">{footer}</footer>}
      </div>
    </dialog>,
    document.body,
  );
}

type ConfirmProps = {
  open: boolean;
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

export function ConfirmDialog({
  open,
  title,
  description,
  detail,
  confirmLabel = "确认",
  cancelLabel = "取消",
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmProps) {
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      description={description}
      dismissable={!busy}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose} autoFocus>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} disabled={busy} onClick={onConfirm}>
            {busy ? "处理中…" : confirmLabel}
          </button>
        </>
      }
    >
      {detail && (
        <div className={`callout ${danger ? "callout-warning" : "callout-info"}`}>
          <p>{detail}</p>
        </div>
      )}
    </Modal>
  );
}
