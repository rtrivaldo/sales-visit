import { ArrowRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  formatRupiah,
  type VisitListItem,
  type VisitSort,
} from "@sales-visit/contracts";
import { Link } from "@tanstack/react-router";

import { ChannelBadge } from "@/components/channel-badge";
import {
  ResponsiveTable,
  SortableTableHead,
} from "@/components/data-table-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatTime } from "@/lib/formatters";

import type { VisitFilters } from "../lib/filter-visits";

const columns: { field: VisitSort; label: string; numeric?: boolean }[] = [
  { field: "outletName", label: "Outlet" },
  { field: "salesForceName", label: "Sales Force" },
  { field: "visitedAt", label: "Waktu kunjungan" },
  { field: "digiposBalance", label: "Saldo Digipos", numeric: true },
  { field: "reportingPeriod", label: "Periode" },
  { field: "totalPurchase", label: "Total Belanja", numeric: true },
  { field: "submissionChannel", label: "Kanal pelaporan" },
  { field: "stockReportCount", label: "Laporan stok", numeric: true },
];
export function VisitTable({
  rows,
  filters,
  loading,
  filtered,
  onSort,
  outletContext = false,
  outletReturn,
}: {
  rows: VisitListItem[];
  filters: VisitFilters;
  loading: boolean;
  filtered: boolean;
  onSort: (field: VisitSort) => void;
  outletContext?: boolean;
  outletReturn?: string;
}) {
  return (
    <ResponsiveTable testId="visit-table-wrapper">
      <Table
        aria-label="Daftar kunjungan; geser horizontal untuk kolom lainnya"
        tabIndex={0}
        aria-busy={loading}
      >
        <TableHeader>
          <TableRow>
            {columns
              .filter(
                (column) => !outletContext || column.field !== "outletName"
              )
              .map(({ field, label, numeric }) => (
                <SortableTableHead
                  key={field}
                  label={label}
                  numeric={numeric}
                  active={filters.sort === field}
                  direction={filters.direction}
                  onSort={() => onSort(field)}
                />
              ))}
            <TableHead>
              <span className="sr-only">Detail</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={outletContext ? 8 : 9}>
                <p role="status" className="text-muted-foreground p-2 text-sm">
                  Memuat kunjungan…
                </p>
                <Skeleton className="h-28 w-full" />
              </TableCell>
            </TableRow>
          ) : rows.length ? (
            rows.map((visit) => {
              const outlet = visit.outlet ?? {
                  id: visit.outletId,
                  name: visit.outletId,
                },
                member = visit.member ?? {
                  id: visit.salesForceId,
                  name: visit.salesForceId,
                };
              return (
                <TableRow key={visit.id}>
                  {!outletContext && (
                    <TableCell>
                      <Link
                        className="block max-w-64 truncate font-medium underline-offset-4 hover:underline"
                        title={outlet.name}
                        to="/visits/$visitId"
                        params={{ visitId: visit.id }}
                        search={filters}
                      >
                        {outlet.name}
                      </Link>
                      <span className="text-muted-foreground mt-1 block text-xs">
                        {visit.outletId}
                      </span>
                    </TableCell>
                  )}
                  <TableCell>
                    <span
                      className="block max-w-56 truncate"
                      title={member.name}
                    >
                      {member.name}
                    </span>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatTime(visit.visitedAt)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {visit.digiposBalance === undefined
                      ? "—"
                      : formatRupiah(visit.digiposBalance)}
                  </TableCell>
                  <TableCell>
                    {visit.reportingWeek === undefined ||
                    visit.reportingMonth === undefined ||
                    visit.reportingYear === undefined
                      ? "—"
                      : `Minggu ke-${visit.reportingWeek} · ${visit.reportingMonth}/${visit.reportingYear}`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {visit.totalPurchase === undefined
                      ? "—"
                      : formatRupiah(visit.totalPurchase)}
                  </TableCell>
                  <TableCell>
                    <ChannelBadge channel={visit.submissionChannel} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <Badge
                      variant={visit.stockReportCount ? "secondary" : "outline"}
                    >
                      {visit.stockReportCount
                        ? `${visit.stockReportCount} laporan`
                        : "Tidak ada"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button
                      nativeButton={false}
                      variant="ghost"
                      render={
                        <Link
                          to="/visits/$visitId"
                          params={{ visitId: visit.id }}
                          search={{
                            ...filters,
                            ...(outletReturn ? { outletReturn } : {}),
                          }}
                          aria-label={`Lihat kunjungan ${visit.id}`}
                        />
                      }
                    >
                      Lihat Detail <ArrowRightIcon data-icon="inline-end" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })
          ) : (
            <TableRow>
              <TableCell colSpan={outletContext ? 8 : 9}>
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <MagnifyingGlassIcon />
                    </EmptyMedia>
                    <EmptyTitle>
                      {filtered
                        ? "Tidak ada kunjungan yang sesuai"
                        : "Belum ada laporan kunjungan"}
                    </EmptyTitle>
                    <EmptyDescription>
                      Coba kata kunci lain atau hapus filter untuk melihat semua
                      kunjungan.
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
