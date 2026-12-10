import type { ScheduleSort, ScheduleTablePage } from "@sales-visit/contracts";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import {
  NumberedPagination,
  ResponsiveTable,
  SortableTableHead,
} from "@/components/data-table-controls";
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

import { scheduleDays, type ScheduleRow } from "../lib/schedule-data";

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
  managementActions,
}: {
  rows: ScheduleRow[];
  own: boolean;
  sort: ScheduleSort;
  direction: "asc" | "desc";
  onSort: (sort: ScheduleSort) => void;
  loading?: boolean;
  managementActions?: (row: ScheduleRow) => ReactNode;
}) {
  const visible = columns.filter((column) => !own || !column.management);
  return (
    <ResponsiveTable testId="schedule-table-wrapper">
      <Table
        aria-label="Jadwal kunjungan; geser horizontal untuk kolom lainnya"
        aria-busy={loading}
        tabIndex={0}
      >
        <TableHeader>
          <TableRow>
            {visible.map(({ field, label }) => (
              <SortableTableHead
                key={field}
                label={label}
                active={field === sort}
                direction={direction}
                onSort={() => onSort(field)}
              />
            ))}
            <TableHead>Laporan</TableHead>
            {managementActions && <TableHead>Kelola</TableHead>}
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
                {managementActions && (
                  <TableCell>{managementActions(row)}</TableCell>
                )}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell
                colSpan={visible.length + 1 + (managementActions ? 1 : 0)}
              >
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
    </ResponsiveTable>
  );
}

export function SchedulePagination({
  data,
  onPage,
}: {
  data: Pick<ScheduleTablePage, "page" | "pageSize" | "total" | "items">;
  onPage: (page: number) => void;
}) {
  return (
    <NumberedPagination
      page={data.page}
      pageSize={data.pageSize}
      total={data.total}
      count={data.items.length}
      recordLabel="jadwal"
      navigationLabel="Halaman jadwal"
      onPage={onPage}
    />
  );
}
