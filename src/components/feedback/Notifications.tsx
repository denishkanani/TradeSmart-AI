import { useEffect, useRef } from 'react';
import { Bell, Info, X } from 'lucide-react';
import { EmptyState } from './States';

export interface NotificationEntry {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  category: 'SYSTEM' | 'ROADMAP';
  unread?: boolean;
}

export interface NotificationButtonProps {
  unreadCount: number;
  open: boolean;
  onToggle: () => void;
}

export function NotificationButton({ unreadCount, open, onToggle }: NotificationButtonProps) {
  return (
    <button
      type="button"
      aria-label={`Notifications (${unreadCount} unread)`}
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={onToggle}
      className={[
        'relative inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors shrink-0',
        open
          ? 'border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-300'
          : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white',
      ].join(' ')}
    >
      <Bell className="h-4 w-4" aria-hidden="true" />
      {unreadCount > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--ts-color-primary)] px-1 text-[10px] font-bold text-[var(--ts-text-on-primary)] ts-tabular">
          {unreadCount}
        </span>
      )}
    </button>
  );
}

export interface NotificationPanelProps {
  open: boolean;
  items: NotificationEntry[];
  onClose: () => void;
  onMarkAllRead?: () => void;
  onOpenCenter?: () => void;
}

export function NotificationPanel({
  open,
  items,
  onClose,
  onMarkAllRead,
  onOpenCenter,
}: NotificationPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Notifications panel"
      className="absolute right-0 top-12 z-[var(--ts-z-dropdown)] w-[min(360px,calc(100vw-2rem))] rounded-xl border border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] p-4 shadow-[var(--ts-shadow-elevated)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--ts-border-subtle)] pb-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Notifications</h3>
          <p className="text-xs text-[var(--ts-text-muted)]">Informational Alerts &amp; Reports</p>
        </div>
        <div className="flex items-center gap-2">
          {onMarkAllRead && items.some((i) => i.unread) && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Mark read
            </button>
          )}
          <button
            type="button"
            aria-label="Close notifications panel"
            onClick={onClose}
            className="rounded p-1 text-[var(--ts-text-muted)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto">
        {items.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="Portfolio threshold alerts and IST market summaries appear here."
          />
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-white">
                  <Info className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>{item.title}</span>
                </div>
                {item.unread && (
                  <span className="text-[11px] font-medium text-emerald-400">New</span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ts-text-muted)]">{item.message}</p>
              <p className="mt-1.5 text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                {item.category} · {item.timestamp}
              </p>
            </div>
          ))
        )}
      </div>

      {onOpenCenter && (
        <div className="mt-3 border-t border-[var(--ts-border-subtle)] pt-2.5 text-right">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCenter();
            }}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Open Notification Center &amp; WhatsApp Settings →
          </button>
        </div>
      )}
    </div>
  );
}
