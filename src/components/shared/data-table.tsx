'use client';

import {
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type PaginationState,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils/cn';

/**
 * ตารางข้อมูลมาตรฐานของระบบ (TanStack Table v9): เรียงลำดับ แบ่งหน้า และซ่อนคอลัมน์รองบนจอแคบ
 *
 * ข้อมูลที่ส่งเข้ามาต้องผ่านการกรองสิทธิ์ที่ Server แล้ว ตารางนี้ทำเฉพาะการแสดงผล
 * (ไม่มีการส่งข้อมูลทั้งหมดมากรองสิทธิ์ใน browser — ข้อ 40)
 */
const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

type SortValue = string | number | null | undefined;

export interface DataColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** ระบุเพื่อให้คอลัมน์นี้เรียงลำดับได้ */
  sortValue?: (row: T) => SortValue;
  align?: 'left' | 'right';
  /** ซ่อนคอลัมน์รองเมื่อจอแคบกว่าขนาดที่กำหนด */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const HIDE: Record<NonNullable<DataColumn<unknown>['hideBelow']>, string> = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
};

/** เรียงข้อความด้วยกติกาภาษาไทย (สระนำหน้า/ตัวเลขในข้อความเรียงถูกต้อง) ค่าว่างอยู่ท้ายเสมอ */
function compare(a: SortValue, b: SortValue): number {
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'th', { numeric: true });
}

export function DataTable<T extends RowData>({
  columns,
  rows,
  getRowId,
  caption,
  pageSize = 20,
  initialSort,
  empty,
}: {
  /** กำหนดไว้นอก component หรือใน useMemo — อาร์เรย์ใหม่ทุก render ทำให้ตารางคำนวณซ้ำ */
  columns: readonly DataColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  /** คำอธิบายตารางสำหรับโปรแกรมอ่านหน้าจอ */
  caption: string;
  pageSize?: number;
  initialSort?: { id: string; desc?: boolean };
  /** แสดงแทนตารางเมื่อไม่มีแถว */
  empty: ReactNode;
}) {
  const [sorting, setSorting] = useState<SortingState>(
    initialSort ? [{ id: initialSort.id, desc: initialSort.desc ?? false }] : [],
  );
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });

  const columnDefs = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: column.header,
        accessorFn: (row: T) => column.sortValue?.(row) ?? null,
        cell: (context) => column.cell(context.row.original),
        enableSorting: Boolean(column.sortValue),
        sortFn: (a, b, columnId) => compare(a.getValue<SortValue>(columnId), b.getValue<SortValue>(columnId)),
      })),
    [columns],
  );
  const data = useMemo(() => [...rows], [rows]);

  const table = useTable({
    features,
    columns: columnDefs,
    data,
    getRowId,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    enableSortingRemoval: false,
  });

  if (rows.length === 0) return <>{empty}</>;

  const byId = new Map(columns.map((column) => [column.id, column]));
  const pageRows = table.getRowModel().rows;
  const first = pagination.pageIndex * pagination.pageSize + 1;
  const last = first + pageRows.length - 1;
  const pageCount = table.getPageCount();

  return (
    <div className="flex flex-col">
      <Table>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const column = byId.get(header.column.id);
                const sorted = header.column.getIsSorted();
                const sortable = header.column.getCanSort();
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                    className={cn(
                      column?.align === 'right' && 'text-right',
                      column?.hideBelow && HIDE[column.hideBelow],
                      column?.className,
                    )}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          '-mx-1.5 inline-flex h-8 items-center gap-1 rounded-md px-1.5 transition-colors duration-150 hover:bg-surface-muted/50 hover:text-foreground',
                          sorted && 'text-foreground',
                        )}
                      >
                        {column?.header}
                        {sorted === 'asc' ? (
                          <ArrowUp className="size-3.5" strokeWidth={2} aria-hidden />
                        ) : sorted === 'desc' ? (
                          <ArrowDown className="size-3.5" strokeWidth={2} aria-hidden />
                        ) : (
                          <ArrowUpDown className="size-3.5 opacity-50" strokeWidth={2} aria-hidden />
                        )}
                        <span className="sr-only">
                          {sorted === 'asc'
                            ? '(เรียงจากน้อยไปมาก กดเพื่อสลับ)'
                            : sorted === 'desc'
                              ? '(เรียงจากมากไปน้อย กดเพื่อสลับ)'
                              : '(กดเพื่อเรียงลำดับ)'}
                        </span>
                      </button>
                    ) : (
                      column?.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <tbody>
          {pageRows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => {
                const column = byId.get(cell.column.id);
                return (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      column?.align === 'right' && 'text-right tabular-nums',
                      column?.hideBelow && HIDE[column.hideBelow],
                      column?.className,
                    )}
                  >
                    <table.FlexRender cell={cell} />
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </tbody>
      </Table>

      {pageCount > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-5 py-3">
          <p className="text-caption text-muted-foreground tabular-nums" role="status">
            แสดง {first.toLocaleString('th-TH')}–{last.toLocaleString('th-TH')} จาก {rows.length.toLocaleString('th-TH')} รายการ
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden />
              ก่อนหน้า
            </Button>
            <span className="px-2 text-caption text-muted-foreground tabular-nums">
              หน้า {pagination.pageIndex + 1} / {pageCount}
            </span>
            <Button variant="ghost" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              ถัดไป
              <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
