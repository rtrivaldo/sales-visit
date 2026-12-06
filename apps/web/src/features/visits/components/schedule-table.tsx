import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowsDownUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import type { ScheduleSort, ScheduleTablePage } from "@sales-visit/contracts";
import { Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBusinessDate } from "@/lib/formatters";

import {
  pageNumbers,
  scheduleDays,
  type ScheduleRow,
} from "../lib/schedule-data";

const columns: { field: ScheduleSort; label: string; management?: boolean }[] =
  [
    { field: "salesForceName", label: "Sales Force", management: true },
    { field: "salesForceId", label: "ID Sales Force", management: true },
    { field: "outletName", label: "Outlet" },
    { field: "outletId", label: "ID Outlet" },
    { field: "outletBusinessId", label: "ID bisnis" },
    { field: "outletNoRs", label: "No. RS" },
    { field: "weekday", label: "Hari & tanggal WIB" },
    { field: "status", label: "Status" },
  ];
function Cell({ row, field }: { row: ScheduleRow; field: ScheduleSort }) {
  if (field === "outletName")
    return (
      <Link
        to="/outlets/$outletId"
        params={{ outletId: row.outletId }}
        search={{}}
        className="block max-w-64 truncate font-medium underline underline-offset-4"
        title={row.outletName}
      >
        {row.outletName}
      </Link>
    );
  if (field === "salesForceName")
    return (
      <span className="block max-w-56 truncate" title={row.salesForceName}>
        {row.salesForceName}
      </span>
    );
  if (field === "weekday")
    return (
      <>
        {scheduleDays[row.weekday - 1]}
        <p className="text-muted-foreground text-xs">
          {formatBusinessDate(row.applicableDate)}
        </p>
      </>
    );
  if (field === "status")
    return (
      <Badge variant={row.completedVisitId ? "secondary" : "outline"}>
        {row.completedVisitId ? "Sudah dikunjungi" : "Belum dikunjungi"}
      </Badge>
    );
  return <span className="tabular-nums">{row[field] || "—"}</span>;
}
function Actions({ row, own }: { row: ScheduleRow; own: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {row.completedVisitId && (
        <Button
          nativeButton={false}
          variant="outline"
          render={
            <Link
              to="/visits/$visitId"
              params={{ visitId: row.completedVisitId }}
              search={{}}
            />
          }
        >
          Lihat laporan
        </Button>
      )}
      {own && (
        <Button
          nativeButton={false}
          variant={row.completedVisitId ? "outline" : "default"}
          render={<Link to="/visits/new" search={{ outlet: row.outletId }} />}
        >
          {row.completedVisitId ? "Buat laporan lagi" : "Buat laporan"}
        </Button>
      )}
      {!own && !row.completedVisitId && (
        <span className="text-muted-foreground">—</span>
      )}
    </div>
  );
}

export function ScheduleTable({
  rows,
  own,
  sort,
  direction,
  onSort,
  loading = false,
}: {
  rows: ScheduleRow[];
  own: boolean;
  sort: ScheduleSort;
  direction: "asc" | "desc";
  onSort: (sort: ScheduleSort) => void;
  loading?: boolean;
}) {
  const visible = columns.filter((column) => !own || !column.management);
  return (
    <div
      className="max-w-full min-w-0 overflow-hidden rounded-lg border [&_[data-slot=table-container]]:overscroll-x-contain"
      data-testid="schedule-table-wrapper"
    >
      <Table
        aria-label="Jadwal kunjungan; geser horizontal untuk kolom lainnya"
        aria-busy={loading}
        tabIndex={0}
      >
        <TableHeader>
          <TableRow>
            {visible.map(({ field, label }) => {
              const active = field === sort,
                Icon = !active
                  ? ArrowsDownUpIcon
                  : direction === "asc"
                    ? ArrowUpIcon
                    : ArrowDownIcon;
              return (
                <TableHead
                  key={field}
                  aria-sort={
                    active
                      ? direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    aria-label={`Urutkan ${label} ${active && direction === "asc" ? "menurun" : "menaik"}`}
                    onClick={() => onSort(field)}
                  >
                    {label}
                    <Icon data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </TableHead>
              );
            })}
            <TableHead>Laporan</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? (
            rows.map((row) => (
              <TableRow key={row.id}>
                {visible.map(({ field }) => (
                  <TableCell key={field}>
                    <Cell row={row} field={field} />
                  </TableCell>
                ))}
                <TableCell>
                  <Actions row={row} own={own} />
                </TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={visible.length + 1}>
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>Tidak ada jadwal yang cocok</EmptyTitle>
                    <EmptyDescription>
                      Coba hari, pencarian, atau filter lain sesuai akses Anda.
                      Jadwal kosong bukan berarti semua kunjungan selesai.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export function SchedulePagination({
  data,
  onPage,
}: {
  data: Pick<ScheduleTablePage, "page" | "pageSize" | "total" | "items">;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const start = data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const end = data.total ? start + data.items.length - 1 : 0;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-muted-foreground text-sm">
        Menampilkan {start.toLocaleString("id-ID")}–
        {end.toLocaleString("id-ID")} dari {data.total.toLocaleString("id-ID")}{" "}
        jadwal
      </p>
      <nav
        aria-label="Halaman jadwal"
        className="flex flex-wrap items-center gap-1"
      >
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="min-h-9 min-w-9"
          aria-label="Halaman sebelumnya"
          disabled={data.page === 1}
          onClick={() => onPage(data.page - 1)}
        >
          <CaretLeftIcon aria-hidden="true" />
        </Button>
        {pageNumbers(data.page, pages).map((number, index) =>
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
              variant={number === data.page ? "default" : "outline"}
              aria-label={`Halaman ${number}`}
              aria-current={number === data.page ? "page" : undefined}
              onClick={() => {
                if (number !== data.page) onPage(number);
              }}
              disabled={data.total === 0}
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
          disabled={data.page >= pages}
          onClick={() => onPage(data.page + 1)}
        >
          <CaretRightIcon aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
}
