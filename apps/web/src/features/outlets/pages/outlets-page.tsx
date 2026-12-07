import { ArrowRightIcon, XIcon } from "@phosphor-icons/react";
import {
  isAdministrator,
  type OutletDirectoryQuery,
  type OutletSort,
} from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";

import {
  NumberedPagination,
  ResponsiveTable,
  SortableTableHead,
} from "@/components/data-table-controls";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { OperationalPending } from "@/components/operational-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { accountCacheKey, useAccount } from "@/features/auth/session";
import { FilterSelect } from "@/features/visits/components/filter-select";
import { formatTime } from "@/lib/formatters";

import {
  MemberFilter,
  PeriodControl,
  choices,
} from "../components/outlet-controls";
import { directorySearch } from "../lib/outlet-data";
import { OutletEditor } from "../management/editor";
import { OutletOutcome } from "../management/mutation";

const columns: { key: OutletSort; label: string; numeric?: boolean }[] = [
  { key: "name", label: "Nama Outlet" },
  { key: "businessId", label: "ID Outlet" },
  { key: "noRs", label: "No. RS" },
  { key: "assignedSalesForceCount", label: "Sales Force", numeric: true },
  { key: "totalVisits", label: "Total Kunjungan", numeric: true },
  { key: "latestVisitAt", label: "Kunjungan Terakhir" },
  { key: "visitedInPeriod", label: "Status Kunjungan" },
];
export function OutletsPage() {
  const account = useAccount(),
    own = account?.role === "sales_force",
    data = useLoaderData({ from: "/dashboard/outlets" }),
    search = useSearch({ from: "/dashboard/outlets" }),
    navigate = useNavigate({ from: "/outlets" });
  const requested = directorySearch(
      useRouterState({ select: (state) => state.location.search })
    ),
    loading = useRouterState({ select: (state) => state.isLoading });
  const [message, setMessage] = useState(""),
    [revision, setRevision] = useState(0);
  if (data.scope !== accountCacheKey()) return <OperationalPending />;
  const update = (patch: Partial<OutletDirectoryQuery>, replace = false) =>
    void navigate({
      search: (previous) => directorySearch({ ...previous, ...patch, page: 1 }),
      replace,
      resetScroll: false,
    });
  const sort = (key: OutletSort) =>
    update({
      sort: key,
      direction:
        requested.sort === key && requested.direction === "asc"
          ? "desc"
          : "asc",
    });
  const headers = columns.filter(
    (c) => !own || c.key !== "assignedSalesForceCount"
  );
  const returnState = JSON.stringify(search);
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1
            id="outlet-title"
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight md:text-3xl"
          >
            Daftar Outlet
          </h1>
          <p className="text-muted-foreground text-sm">
            {own
              ? "Daftar outlet terjadwal atau pernah Anda laporkan."
              : account?.role === "supervisor"
                ? "Daftar outlet yang pernah dikunjungi oleh Sales Force dalam pengawasan Anda."
                : "Kelola dan pantau seluruh outlet sesuai cakupan akses Anda."}
          </p>
        </div>
        {isAdministrator(account?.role) && (
          <OutletEditor onMessage={setMessage} />
        )}
      </header>
      {isAdministrator(account?.role) && (
        <>
          <p role="status" aria-live="polite">
            {message}
          </p>
          <OutletOutcome onMessage={setMessage} />
        </>
      )}
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>
            Direktori operasional{" "}
            <Badge variant="secondary">
              {data.total.toLocaleString("id-ID")} outlet
            </Badge>
          </CardTitle>
          <CardDescription>
            Status kunjungan: {data.period.label} (WIB). Total Kunjungan selalu
            seluruh waktu sesuai cakupan akses.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-5">
          <Field>
            <FieldLabel htmlFor="outlet-search">Cari Outlet</FieldLabel>
            <InputGroup>
              <DebouncedSearchInput
                key={revision}
                id="outlet-search"
                grouped
                value={requested.q}
                maxLength={200}
                placeholder="Cari nama outlet, ID Outlet, atau No. RS..."
                onValueChange={(q) => update({ q }, true)}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  aria-label="Hapus pencarian outlet"
                  onClick={() => {
                    setRevision((v) => v + 1);
                    update({ q: "" }, true);
                  }}
                >
                  <XIcon />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {!own && (
              <MemberFilter
                id="outlet-member"
                value={search.salesForceId ?? ""}
                onChange={(salesForceId) =>
                  update({ salesForceId: salesForceId || undefined })
                }
                members={data.members}
              />
            )}
            <FilterSelect
              includeAll={false}
              id="outlet-status"
              label="Status kunjungan"
              value={search.status}
              onChange={(status) =>
                update({ status: status as OutletDirectoryQuery["status"] })
              }
              options={choices([
                ["all", "Semua status"],
                ["visited", "Sudah dikunjungi"],
                ["pending", "Belum dikunjungi"],
              ])}
            />
            <FilterSelect
              includeAll={false}
              id="outlet-scheduled"
              label="Status penjadwalan"
              value={search.scheduled}
              onChange={(scheduled) =>
                update({
                  scheduled: scheduled as OutletDirectoryQuery["scheduled"],
                })
              }
              options={choices([
                ["all", "Semua outlet"],
                ["yes", "Terjadwal"],
                ["no", "Belum terjadwal"],
              ])}
            />
          </FieldGroup>
          <PeriodControl
            value={search.period}
            month={search.month}
            year={search.year}
            onChange={update}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground text-xs">
              {own
                ? "Angka operasional hanya mencakup laporan Anda."
                : "Filter Sales Force memilih outlet terkait; angka operasional tetap mencakup seluruh data sesuai akses Anda."}
            </p>
            <Button
              variant="ghost"
              onClick={() => {
                setRevision((v) => v + 1);
                void navigate({
                  search: directorySearch({}),
                  resetScroll: false,
                });
              }}
            >
              Reset filter
            </Button>
          </div>
          <ResponsiveTable testId="outlet-table-wrapper">
            <Table
              aria-label="Direktori outlet; geser horizontal untuk kolom lainnya"
              aria-busy={loading}
            >
              <TableHeader>
                <TableRow>
                  {headers.map((c) => (
                    <SortableTableHead
                      key={c.key}
                      label={c.label}
                      active={search.sort === c.key}
                      direction={search.direction}
                      numeric={c.numeric}
                      onSort={() => sort(c.key)}
                    />
                  ))}
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={headers.length + 1}>
                      <p role="status">Memuat outlet…</p>
                    </TableCell>
                  </TableRow>
                ) : data.items.length ? (
                  data.items.map((outlet) => (
                    <TableRow key={outlet.id}>
                      <TableCell>
                        <Link
                          to="/outlets/$outletId"
                          params={{ outletId: outlet.id }}
                          search={{ directory: returnState }}
                          className="block max-w-64 truncate font-medium underline underline-offset-4"
                          title={outlet.name}
                        >
                          {outlet.name}
                        </Link>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {outlet.businessId ?? "—"}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {outlet.noRs ?? "—"}
                      </TableCell>
                      {!own && (
                        <TableCell className="text-right tabular-nums">
                          {outlet.assignedSalesForceCount.toLocaleString(
                            "id-ID"
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-right tabular-nums">
                        {outlet.totalVisits.toLocaleString("id-ID")}
                      </TableCell>
                      <TableCell>
                        {outlet.latestVisitAt
                          ? `${formatTime(outlet.latestVisitAt)} WIB`
                          : "Belum pernah dikunjungi"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            outlet.visitedInPeriod ? "secondary" : "outline"
                          }
                        >
                          {outlet.visitedInPeriod
                            ? "Sudah dikunjungi"
                            : "Belum dikunjungi"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          nativeButton={false}
                          variant="ghost"
                          render={
                            <Link
                              to="/outlets/$outletId"
                              params={{ outletId: outlet.id }}
                              search={{ directory: returnState }}
                            />
                          }
                        >
                          Lihat Detail <ArrowRightIcon data-icon="inline-end" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={headers.length + 1}
                      className="py-10 text-center"
                    >
                      Tidak ada Outlet yang sesuai. Ubah pencarian atau reset
                      filter.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </ResponsiveTable>
          <NumberedPagination
            page={data.page}
            pageSize={25}
            pageLimit={4001}
            total={data.total}
            count={data.items.length}
            recordLabel="outlet"
            navigationLabel="Halaman outlet"
            onPage={(page) =>
              void navigate({
                search: (previous) => ({ ...previous, page }),
                resetScroll: false,
              })
            }
          />
        </CardContent>
      </Card>
    </section>
  );
}
