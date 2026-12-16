import { useEffect, useRef } from "react";
import { useT } from "../i18n";
import { AlertTriangle, Trash2, Info, X, Loader2 } from "lucide-react";
import clsx from "clsx";

export type ConfirmVariant = "warning" | "danger" | "primary";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** Optional middle action (between cancel and confirm), e.g. close without saving. */
  secondaryText?: string;
  onSecondary?: () => void;
  /** Visual variant: warning / danger / primary. */
  variant?: ConfirmVariant;
  /** Disables dismiss and confirm while an action is still running. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const VARIANT_STYLES: Record<
  ConfirmVariant,
  { iconBg: string; iconColor: string; icon: typeof AlertTriangle; btn: string }
> = {
  warning: {
    iconBg: "bg-morandi-warning-light/70",
    iconColor: "text-morandi-warning",
    icon: AlertTriangle,
    btn: "btn-morandi-warning",
  },
  danger: {
    iconBg: "bg-morandi-danger-light/70",
    iconColor: "text-morandi-danger",
    icon: Trash2,
    btn: "btn-morandi-danger-solid",
  },
  primary: {
    iconBg: "bg-morandi-accent/10",
    iconColor: "text-morandi-accent",
    btn: "btn-morandi",
    icon: Info,
  },
};

/**
 * Shared confirm dialog.
 *
 * Keyboard: Escape cancels (unless busy). Enter activates the focused control —
 * the confirm button is focused on open so Enter still confirms by default,
 * while Cancel / close keep their own Enter behavior.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmText,
  cancelText,
  secondaryText,
  onSecondary,
  variant = "warning",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useT();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => confirmRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || busy) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    // Capture so nested Escape handlers (e.g. unit browser) do not also fire.
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const s = VARIANT_STYLES[variant];
  const Icon = s.icon;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="overlay-scrim" onClick={busy ? undefined : onCancel} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="relative z-10 card-morandi confirm-panel w-[min(380px,calc(92vw/var(--ui-scale,1)))] max-h-[calc(90vh/var(--ui-scale,1))] overflow-y-auto p-6 shadow-morandi-lg animate-[modalIn_200ms_ease-out]"
      >
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="absolute top-3 right-3 modal-close-btn"
          aria-label={t("common.close")}
        >
          <X className="w-4 h-4" />
        </button>

        <div className={clsx("w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4", s.iconBg)}>
          <Icon className={clsx("w-6 h-6", s.iconColor)} />
        </div>

        <h3 id="confirm-dialog-title" className="text-lg font-semibold text-morandi-text text-center mb-2">{title}</h3>
        <p className="text-sm text-morandi-text-secondary text-center mb-6 leading-relaxed break-words">{message}</p>

        {/* Primary row: Cancel | Confirm. Destructive secondary sits alone below to avoid mis-taps. */}
        <div className="flex flex-col items-center gap-3">
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={onCancel} disabled={busy} className="btn-morandi-ghost min-w-[88px] justify-center">
              {cancelText ?? t("common.cancel")}
            </button>
            <button
              ref={confirmRef}
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className={clsx(s.btn, "min-w-[88px] inline-flex items-center justify-center gap-1.5")}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {confirmText ?? t("common.confirm")}
            </button>
          </div>
          {onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              disabled={busy}
              className="text-xs text-morandi-danger hover:underline disabled:opacity-50 disabled:no-underline px-2 py-1"
            >
              {secondaryText}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
