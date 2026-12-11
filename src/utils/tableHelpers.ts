/**
 * @fileoverview Pure pagination and table sorting/filtering utilities.
 */

export type SortDirection = 'asc' | 'desc';

export interface PaginationRange {
  currentPage: number;
  totalPages: number;
  startItem: number;
  endItem: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

export function calculatePagination(totalItems: number, pageSize: number, requestedPage: number): PaginationRange {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(Math.max(0, totalItems) / safePageSize));
  const currentPage = Math.min(Math.max(1, Math.floor(requestedPage)), totalPages);
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * safePageSize + 1;
  const endItem = totalItems === 0 ? 0 : Math.min(totalItems, currentPage * safePageSize);

  return {
    currentPage,
    totalPages,
    startItem,
    endItem,
    hasPrevious: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}

export function paginateSlice<T>(items: readonly T[], currentPage: number, pageSize: number): T[] {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const safePage = Math.max(1, Math.floor(currentPage));
  const startIndex = (safePage - 1) * safePageSize;
  return items.slice(startIndex, startIndex + safePageSize);
}

export function sortRowsByKey<T>(
  rows: readonly T[],
  accessor: (row: T) => string | number,
  direction: SortDirection,
): T[] {
  return [...rows].sort((a, b) => {
    const valA = accessor(a);
    const valB = accessor(b);
    let cmp = 0;
    if (typeof valA === 'number' && typeof valB === 'number') {
      cmp = valA - valB;
    } else {
      cmp = String(valA).localeCompare(String(valB), 'en-IN', { numeric: true });
    }
    return direction === 'asc' ? cmp : -cmp;
  });
}
