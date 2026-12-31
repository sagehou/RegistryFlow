import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dismissable?: boolean;
};

export function Modal({ open, onClose, title, children, footer, wide = false, dismissable = true }: ModalProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutside = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      if (dialogRef.current?.open) dialogRef.current.close();
      setMounted(false);
      setClosing(false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (mounted && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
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

  const outside = (e: PointerEvent) => {
    const r = dialogRef.current?.getBoundingClientRect();
    return !!r && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`rf-dialog ${wide ? "rf-dialog-wide" : ""} ${closing ? "is-closing" : ""}`}
      {...({ closedby: dismissable ? "any" : "closerequest" } as Record<string, string>)}
      onPointerDown={(e) => { if (dismissable) pressedOutside.current = outside(e.nativeEvent); }}
      onPointerUp={(e) => {
        if (dismissable && pressedOutside.current && outside(e.nativeEvent)) {
          pressedOutside.current = false;
          onClose();
        }
      }}
    >
      <div className="dialog-card">
        <header className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          {dismissable && (
            <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
              <X size={17} />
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

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "确认",
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      dismissable={!busy}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>取消</button>
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} disabled={busy} onClick={onConfirm} autoFocus>
            {busy ? "处理中…" : confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
