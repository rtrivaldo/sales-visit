import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowsDownUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { TableHead } from "@/components/ui/table";
import { pageNumbers } from "@/lib/page-numbers";

export function ResponsiveTable({
  children,
  testId,
}: {
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="max-w-full min-w-0 overflow-hidden rounded-lg border [&_[data-slot=table-container]]:overscroll-x-contain"
      data-testid={testId}
    >
      {children}
    </div>
  );
}
export function SortableTableHead({
  label,
  active,
  direction,
  onSort,
  numeric = false,
}: {
  label: string;
  active: boolean;
  direction: "asc" | "desc";
  onSort: () => void;
  numeric?: boolean;
}) {
  const Icon = !active
    ? ArrowsDownUpIcon
    : direction === "asc"
      ? ArrowUpIcon
      : ArrowDownIcon;
  return (
    <TableHead
      aria-sort={
        active ? (direction === "asc" ? "ascending" : "descending") : "none"
      }
      className={numeric ? "text-right" : undefined}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11"
        aria-label={`Urutkan ${label} ${active && direction === "asc" ? "menurun" : "menaik"}`}
        onClick={onSort}
      >
        {label}
        <Icon data-icon="inline-end" aria-hidden="true" />
      </Button>
    </TableHead>
  );
}
export function NumberedPagination({
  page,
  pageSize,
  total,
  count,
  recordLabel,
  navigationLabel,
  onPage,
  pageLimit = Infinity,
}: {
  page: number;
  pageSize: number;
  total: number;
  count: number;
  recordLabel: string;
  navigationLabel: string;
  onPage: (page: number) => void;
  pageLimit?: number;
}) {
  const pages = Math.min(pageLimit, Math.max(1, Math.ceil(total / pageSize)));
  const start = total ? (page - 1) * pageSize + 1 : 0,
    end = total ? start + count - 1 : 0;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-muted-foreground text-sm">
        Menampilkan {start.toLocaleString("id-ID")}–
        {end.toLocaleString("id-ID")} dari {total.toLocaleString("id-ID")}{" "}
        {recordLabel}
      </p>
      <nav
        aria-label={navigationLabel}
        className="flex flex-wrap items-center gap-1"
      >
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="min-h-9 min-w-9"
          aria-label="Halaman sebelumnya"
          disabled={page === 1}
          onClick={() => onPage(page - 1)}
        >
          <CaretLeftIcon aria-hidden="true" />
        </Button>
        {pageNumbers(page, pages).map((number, index) =>
          number === "ellipsis" ? (
            <span key={`ellipsis-${index}`} aria-hidden="true" className="px-1">
              …
            </span>
          ) : (
            <Button
              type="button"
              key={number}
              size="icon-sm"
              className="min-h-9 min-w-9"
              variant={number === page ? "default" : "outline"}
              aria-label={`Halaman ${number}`}
              aria-current={number === page ? "page" : undefined}
              onClick={() => {
                if (number !== page) onPage(number);
              }}
              disabled={total === 0}
            >
              {number}
            </Button>
          )
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="min-h-9 min-w-9"
          aria-label="Halaman berikutnya"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <CaretRightIcon aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
}
