import React, { useId, useState } from 'react';

export interface TooltipProps {
  content: string;
  children: React.ReactNode;
  placement?: 'top' | 'bottom';
}

export function Tooltip({ content, children, placement = 'top' }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const tooltipId = useId();

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      <span aria-describedby={visible ? tooltipId : undefined}>{children}</span>
      {visible && (
        <span
          id={tooltipId}
          role="tooltip"
          className={[
            'pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--ts-border-default)]',
            'bg-[#0B101A] px-2.5 py-1 text-xs font-medium text-slate-100 shadow-[var(--ts-shadow-surface)] z-[var(--ts-z-tooltip)]',
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          ].join(' ')}
        >
          {content}
        </span>
      )}
    </span>
  );
}
