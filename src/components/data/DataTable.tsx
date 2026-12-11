import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { paginateSlice, sortRowsByKey, type SortDirection } from '../../utils/tableHelpers';
import { EmptyState, ErrorState, LoadingSkeleton } from '../feedback/States';
import { Pagination } from './Pagination';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortAccessor?: (row: T) => string | number;
  renderCell: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  caption: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  pageSize?: number;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading = false,
  errorMessage = null,
  onRetry,
  emptyTitle = 'No records available',
  emptyDescription = 'Records will appear here once data is loaded in subsequent phases.',
  pageSize = 5,
}: DataTableProps<T>) {
  const [sortState, setSortState] = useState<{ columnId: string; direction: SortDirection } | null>(null);
  const [page, setPage] = useState(1);

  const sortedRows = useMemo(() => {
    if (!sortState) return rows;
    const col = columns.find((c) => c.id === sortState.columnId);
    if (!col?.sortAccessor) return rows;
    return sortRowsByKey(rows, col.sortAccessor, sortState.direction);
  }, [rows, columns, sortState]);

  const pagedRows = useMemo(() => paginateSlice(sortedRows, page, pageSize), [sortedRows, page, pageSize]);

  if (loading) {
    return <LoadingSkeleton variant="table" rows={pageSize} />;
  }

  if (errorMessage) {
    return <ErrorState title="Unable to load table" message={errorMessage} onRetry={onRetry} />;
  }

  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const handleSort = (col: DataTableColumn<T>) => {
    if (!col.sortable || !col.sortAccessor) return;
    setPage(1);
    setSortState((prev) => {
      if (!prev || prev.columnId !== col.id) {
        return { columnId: col.id, direction: 'asc' };
      }
      return { columnId: col.id, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
    });
  };

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
        <table className="w-full min-w-[540px] border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] text-xs font-medium text-[var(--ts-text-muted)]">
              {columns.map((col) => {
                const isSorted = sortState?.columnId === col.id;
                const alignRight = col.align === 'right';
                return (
                  <th
                    key={col.id}
                    scope="col"
                    className={`px-4 py-3 whitespace-nowrap ${alignRight ? 'text-right' : 'text-left'}`}
                  >
                    {col.sortable && col.sortAccessor ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className={`inline-flex items-center gap-1.5 hover:text-white ${
                          alignRight ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortState.direction === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ts-border-subtle)]">
            {pagedRows.map((row) => (
              <tr
                key={rowKey(row)}
                className="transition-colors hover:bg-[var(--ts-bg-surface-hover)]/60"
              >
                {columns.map((col) => (
                  <td
                    key={col.id}
                    className={`px-4 py-3 ${col.align === 'right' ? 'text-right ts-tabular' : 'text-left'}`}
                  >
                    {col.renderCell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length > pageSize && (
        <Pagination
          totalItems={sortedRows.length}
          pageSize={pageSize}
          currentPage={page}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
