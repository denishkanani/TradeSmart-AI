import { ChevronLeft, ChevronRight } from 'lucide-react';
import { calculatePagination } from '../../utils/tableHelpers';

export interface PaginationProps {
  totalItems: number;
  pageSize: number;
  currentPage: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

export function Pagination({
  totalItems,
  pageSize,
  currentPage,
  onPageChange,
  disabled = false,
}: PaginationProps) {
  const range = calculatePagination(totalItems, pageSize, currentPage);

  return (
    <nav
      aria-label="Table pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ts-border-subtle)] pt-3 text-xs text-[var(--ts-text-muted)]"
    >
      <p className="ts-tabular">
        Showing <span className="font-medium text-[var(--ts-text-primary)]">{range.startItem}</span>
        {' – '}
        <span className="font-medium text-[var(--ts-text-primary)]">{range.endItem}</span> of{' '}
        <span className="font-medium text-[var(--ts-text-primary)]">{totalItems}</span>
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || !range.hasPrevious}
          aria-label="Previous page"
          onClick={() => onPageChange(range.currentPage - 1)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 font-medium text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Prev</span>
        </button>

        <span className="px-2 ts-tabular text-[var(--ts-text-secondary)]">
          Page {range.currentPage} / {range.totalPages}
        </span>

        <button
          type="button"
          disabled={disabled || !range.hasNext}
          aria-label="Next page"
          onClick={() => onPageChange(range.currentPage + 1)}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2.5 font-medium text-[var(--ts-text-secondary)] hover:bg-[var(--ts-bg-surface-hover)] hover:text-white disabled:opacity-40 disabled:pointer-events-none"
        >
          <span>Next</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
