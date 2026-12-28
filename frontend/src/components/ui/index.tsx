import { useEffect, useId, useRef, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export { AnvilLogo } from "./AnvilLogo";

export type Tone = "neutral" | "ok" | "warn" | "err" | "info" | "accent";

export function StatusDot({
  tone = "neutral",
  pulse = false,
  title,
}: {
  tone?: Tone;
  pulse?: boolean;
  title?: string;
}) {
  return (
    <span
      className={`status-dot status-dot-${tone}${pulse ? " is-pulse" : ""}`}
      title={title}
      aria-hidden={title ? undefined : true}
    />
  );
}

const BANNER_ICON = {
  warn: AlertTriangle,
  err: AlertCircle,
  ok: CheckCircle2,
  info: Info,
  neutral: Info,
  accent: Info,
} as const;

export function Banner({
  tone = "info",
  title,
  children,
  action,
  className = "",
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = BANNER_ICON[tone];
  return (
    <div className={`banner banner-${tone} ${className}`} role={tone === "err" ? "alert" : "status"}>
      <div className="banner-body">
        <Icon size={16} strokeWidth={1.9} className="banner-icon" />
        <div className="banner-content">
          {title && <div className="banner-title">{title}</div>}
          {children && <div className="banner-desc">{children}</div>}
        </div>
      </div>
      {action && <div className="banner-action">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumb,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div className="page-header-main">
        {breadcrumb && <div className="page-breadcrumb">{breadcrumb}</div>}
        <h2 className="page-title">{title}</h2>
        {subtitle && <div className="page-subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  sub,
  tone,
  right,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`card stat-tile ${className}`}>
      <div className="stat-tile-head">
        <span className="stat-tile-label">{label}</span>
        {right ?? (tone ? <StatusDot tone={tone} /> : null)}
      </div>
      <div className={`stat-tile-value mono${tone ? ` tone-${tone}` : ""}`}>{value}</div>
      {sub && <div className="stat-tile-sub">{sub}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-state-icon">{icon}</div>}
      <div className="empty-state-title">{title}</div>
      {description && <div className="empty-state-desc">{description}</div>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  error,
  confirmLabel,
  cancelLabel,
  danger = false,
  pending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  error?: string | null;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        if (typeof dlg.showModal === "function") dlg.showModal();
        else dlg.setAttribute("open", "");
      }
      // For destructive confirmations, focus Cancel by default to prevent accidental Enter confirms.
      cancelBtnRef.current?.focus();
    } else if (dlg.open) {
      if (typeof dlg.close === "function") dlg.close();
      else dlg.removeAttribute("open");
    }
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onCancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onCancel();
      }}
    >
      <div className="modal-body">
        <div id={titleId} className="modal-title">{title}</div>
        {description && <div id={descId} className="modal-desc">{description}</div>}
        {error && (
          <div className="banner banner-err" role="alert" style={{ padding: "8px 10px", fontSize: 12 }}>
            <div className="banner-desc mono">{error}</div>
          </div>
        )}
        <div className="modal-actions">
          <button ref={cancelBtnRef} type="button" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? "btn-danger" : "btn-primary"}
            onClick={onConfirm}
            disabled={pending}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
