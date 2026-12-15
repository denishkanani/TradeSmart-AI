import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'warning' | 'error' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
}

export interface ToastProps extends ToastItem {
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES: Record<ToastVariant, { border: string; iconColor: string; Icon: typeof Info }> = {
  success: {
    border: 'border-emerald-500/40 bg-[#0A1613]',
    iconColor: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  warning: {
    border: 'border-amber-500/40 bg-[#171208]',
    iconColor: 'text-amber-400',
    Icon: AlertCircle,
  },
  error: {
    border: 'border-rose-500/40 bg-[#180B10]',
    iconColor: 'text-rose-400',
    Icon: AlertCircle,
  },
  info: {
    border: 'border-sky-500/40 bg-[#0A131D]',
    iconColor: 'text-sky-400',
    Icon: Info,
  },
};

export function Toast({ id, title, description, variant = 'info', onDismiss }: ToastProps) {
  const style = VARIANT_STYLES[variant];
  const Icon = style.Icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex w-full max-w-sm items-start gap-3 rounded-xl border p-3.5 shadow-[var(--ts-shadow-elevated)] ${style.border}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{description}</p>}
      </div>
      <button
        type="button"
        aria-label={`Dismiss notification: ${title}`}
        onClick={() => onDismiss(id)}
        className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[var(--ts-z-toast)] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <Toast key={toast.id} {...toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
