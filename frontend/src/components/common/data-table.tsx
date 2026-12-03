import type { ReactNode } from 'react'

import { EmptyState } from '@/components/common/empty-state'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

/**
 * Minimal column definition for DataTable. `cell` receives the row and its
 * index and returns renderable content — keep it a pure function of the row.
 */
export interface DataTableColumn<T> {
  id: string
  header: ReactNode
  cell: (row: T, index: number) => ReactNode
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  data: T[]
  isLoading?: boolean
  /** Number of skeleton rows shown while loading. Defaults to 5. */
  loadingRows?: number
  /** Content shown when `data` is empty and not loading. */
  emptyState?: ReactNode
  /** Stable key extractor; falls back to the row index. */
  getRowKey?: (row: T, index: number) => string | number
  /** Optional caption for screen readers / visible table description. */
  caption?: string
  className?: string
}

/**
 * Lightweight, type-safe table foundation for list screens. Handles column
 * headers, loading skeletons, and empty states; wraps in a horizontally
 * scrollable bordered region for narrow viewports. Intentionally not a full
 * data-grid framework — sorting/filtering/pagination belong to features.
 */
export function DataTable<T>({
  columns,
  data,
  isLoading = false,
  loadingRows = 5,
  emptyState,
  getRowKey,
  caption,
  className,
}: DataTableProps<T>) {
  const colSpan = columns.length

  return (
    <div
      className={cn(
        'overflow-x-auto rounded-lg border border-border bg-card',
        className,
      )}
    >
      <Table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => (
              <TableHead key={column.id} scope="col">
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            Array.from({ length: loadingRows }, (_, rowIndex) => (
              <TableRow key={`skeleton-${rowIndex}`} className="hover:bg-transparent">
                {columns.map((column) => (
                  <TableCell key={column.id}>
                    <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : data.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={colSpan} className="p-0">
                {emptyState ?? <EmptyState />}
              </TableCell>
            </TableRow>
          ) : (
            data.map((row, rowIndex) => (
              <TableRow key={getRowKey ? getRowKey(row, rowIndex) : rowIndex}>
                {columns.map((column) => (
                  <TableCell key={column.id}>
                    {column.cell(row, rowIndex)}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
