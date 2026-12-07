import { StorefrontIcon } from "@phosphor-icons/react";
import {
  isAdministrator,
  type OutletDashboardQuery,
  type VisitSort,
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
import { OperationalPending } from "@/components/operational-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { accountCacheKey, useAccount } from "@/features/auth/session";
import { FilterSelect } from "@/features/visits/components/filter-select";
import { VisitTable } from "@/features/visits/components/visit-table";
import { validateVisitSearch } from "@/features/visits/lib/filter-visits";
import { scheduleDays } from "@/features/visits/lib/schedule-data";
import { formatBusinessDate } from "@/lib/formatters";

import {
  MemberFilter,
  PeriodControl,
  choices,
} from "../components/outlet-controls";
import { OutletOverviewPanel } from "../components/outlet-overview";
import { OutletStockRow } from "../components/outlet-stock-row";
import {
  detailSearch,
  directoryReturn,
  type OutletDetailSearch,
} from "../lib/outlet-data";
import { OutletDelete } from "../management/delete-dialog";
import { OutletEditor } from "../management/editor";
import { OutletOutcome } from "../management/mutation";

const tabs = [
  ["overview", "Ringkasan"],
  ["schedules", "Jadwal Kunjungan"],
  ["visits", "Riwayat Kunjungan"],
  ["stock", "Riwayat Stok"],
] as const;
export function OutletDetailPage() {
  const account = useAccount(),
    own = account?.role === "sales_force",
    data = useLoaderData({ from: "/dashboard/outlets/$outletId" }),
    search = useSearch({ from: "/dashboard/outlets/$outletId" }),
    navigate = useNavigate({ from: "/outlets/$outletId" }),
    loading = useRouterState({ select: (state) => state.isLoading });
  const [message, setMessage] = useState("");
  if (data.scope !== accountCacheKey()) return <OperationalPending />;
  const { outlet, managed, dashboard } = data;
  const update = (patch: Partial<OutletDetailSearch>) =>
    void navigate({
      search: (previous) => detailSearch({ ...previous, ...patch }),
      resetScroll: false,
    });
  const visitPatch = (patch: Partial<OutletDetailSearch>) =>
    update({ ...patch, vPage: 1 });
  const reportPatch = (patch: Partial<OutletDetailSearch>) =>
    update({ ...patch, reportPage: 1 });
  const visitFilters = validateVisitSearch({
    outlet: outlet.id,
    sort: search.vSort,
    direction: search.vDirection,
    offset: String(((data.visits?.page ?? search.vPage) - 1) * 25),
    dateFrom: search.vFrom,
    dateTo: search.vTo,
    reportingMonth: search.vMonth,
    reportingYear: search.vYear,
    member: search.vMember,
    channel: search.vChannel,
    stock: search.vStock,
  });
  const sortVisit = (sort: VisitSort) =>
    visitPatch({
      vSort: sort,
      vDirection:
        search.vSort === sort && search.vDirection === "asc" ? "desc" : "asc",
    });
  const scheduleSort = (sort: OutletDashboardQuery["scheduleSort"]) =>
    update({
      schedulePage: 1,
      scheduleSort: sort,
      scheduleDirection:
        search.scheduleSort === sort && search.scheduleDirection === "asc"
          ? "desc"
          : "asc",
    });
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <Link
        to="/outlets"
        search={directoryReturn(search.directory)}
        className="w-fit text-sm underline underline-offset-4"
      >
        Kembali ke Daftar Outlet
      </Link>
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <StorefrontIcon
            className="text-muted-foreground mt-1 size-7 shrink-0"
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-col gap-2">
            <h1
              id="outlet-title"
              tabIndex={-1}
              className="text-2xl font-semibold tracking-tight break-words md:text-3xl"
            >
              {outlet.name}
            </h1>
            <p className="text-muted-foreground text-sm break-all">
              ID Outlet: {outlet.businessId ?? "—"} · No. RS:{" "}
              {outlet.noRs ?? "—"}
            </p>
          </div>
        </div>
        {isAdministrator(account?.role) && managed && (
          <div className="flex flex-wrap items-start gap-2">
            <OutletEditor row={managed} onMessage={setMessage} />
            <OutletDelete row={managed} onMessage={setMessage} />
          </div>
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
      <Tabs
        value={search.tab}
        onValueChange={(value) =>
          update({ tab: String(value) as OutletDashboardQuery["tab"] })
        }
      >
        <div className="scrollbar-hidden min-w-0 overflow-x-auto">
          <TabsList aria-label="Pemantauan outlet" activateOnFocus={false}>
            {tabs.map(([value, label]) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {tabs.map(([tab]) => (
          <TabsContent key={tab} value={tab}>
            {loading ? (
              <OperationalPending />
            ) : tab === "overview" && dashboard.overview ? (
              <div className="flex min-w-0 flex-col gap-5">
                <PeriodControl
                  all
                  value={search.period}
                  month={search.month}
                  year={search.year}
                  onChange={update}
                />
                <OutletOverviewPanel
                  data={dashboard.overview}
                  period={dashboard.period}
                />
              </div>
            ) : null}
            {!loading && tab === "schedules" && dashboard.schedules && (
              <div className="flex min-w-0 flex-col gap-4">
                <p className="text-muted-foreground text-sm">
                  Jadwal berulang setiap pekan (Senin–Minggu), bukan
                  rekonstruksi kinerja historis. Status dari tanggal yang
                  berlaku pada pekan ini; hari mendatang tidak berarti
                  terlambat.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {scheduleDays.map((label, index) => (
                    <div key={label} className="rounded-md border p-3 text-sm">
                      <p>{label}</p>
                      <p className="font-medium tabular-nums">
                        {(
                          dashboard.schedules!.days.find(
                            (d) => d.weekday === index + 1
                          )?.total ?? 0
                        ).toLocaleString("id-ID")}{" "}
                        jadwal
                      </p>
                    </div>
                  ))}
                </div>
                <ResponsiveTable>
                  <Table aria-label="Jadwal outlet; geser horizontal untuk kolom lainnya">
                    <TableHeader>
                      <TableRow>
                        {(
                          [
                            ["salesForceName", "Sales Force"],
                            ["salesForceId", "ID Sales Force"],
                            ["weekday", "Hari Kunjungan"],
                          ] as const
                        ).map(([key, label]) => (
                          <SortableTableHead
                            key={key}
                            label={label}
                            active={search.scheduleSort === key}
                            direction={search.scheduleDirection}
                            onSort={() => scheduleSort(key)}
                          />
                        ))}
                        <TableHead>Tanggal pekan ini</TableHead>
                        <SortableTableHead
                          label="Status Kunjungan"
                          active={search.scheduleSort === "status"}
                          direction={search.scheduleDirection}
                          onSort={() => scheduleSort("status")}
                        />
                        <TableHead>Detail Laporan</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dashboard.schedules.items.length ? (
                        dashboard.schedules.items.map((row) => (
                          <TableRow key={row.id}>
                            <TableCell>{row.salesForceName}</TableCell>
                            <TableCell>{row.salesForceId}</TableCell>
                            <TableCell>
                              {scheduleDays[row.weekday - 1]}
                            </TableCell>
                            <TableCell>
                              {formatBusinessDate(row.applicableDate)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  row.completedVisitId ? "secondary" : "outline"
                                }
                              >
                                {row.completedVisitId
                                  ? "Sudah dikunjungi"
                                  : "Belum dikunjungi"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {row.completedVisitId ? (
                                <Button
                                  nativeButton={false}
                                  variant="ghost"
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
                              ) : (
                                "—"
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      ) : (
                        <TableRow>
                          <TableCell colSpan={6}>
                            Belum ada jadwal yang dapat Anda akses.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </ResponsiveTable>
                <NumberedPagination
                  page={dashboard.schedules.page}
                  pageSize={25}
                  pageLimit={4001}
                  total={dashboard.schedules.total}
                  count={dashboard.schedules.items.length}
                  recordLabel="jadwal"
                  navigationLabel="Halaman jadwal outlet"
                  onPage={(schedulePage) => update({ schedulePage })}
                />
              </div>
            )}
            {!loading && tab === "visits" && data.visits && (
              <div className="flex min-w-0 flex-col gap-4">
                <p className="text-muted-foreground text-sm">
                  Riwayat berdasarkan waktu kunjungan WIB. Bulan/tahun pelaporan
                  adalah periode yang dicatat pelapor, bukan bulan waktu
                  kunjungan.
                </p>
                <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="visit-from">
                      Dari tanggal (WIB)
                    </FieldLabel>
                    <Input
                      id="visit-from"
                      type="date"
                      value={search.vFrom}
                      onChange={(e) => visitPatch({ vFrom: e.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="visit-to">
                      Sampai tanggal (WIB)
                    </FieldLabel>
                    <Input
                      id="visit-to"
                      type="date"
                      value={search.vTo}
                      onChange={(e) => visitPatch({ vTo: e.target.value })}
                    />
                  </Field>
                  {!own && (
                    <MemberFilter
                      id="visit-member"
                      members={data.members}
                      value={search.vMember}
                      onChange={(vMember) => visitPatch({ vMember })}
                    />
                  )}
                  <FilterSelect
                    id="visit-channel"
                    label="Kanal pelaporan"
                    value={search.vChannel}
                    onChange={(vChannel) => visitPatch({ vChannel })}
                    options={choices([
                      ["web", "Dashboard Web"],
                      ["telegram", "Telegram Bot"],
                    ])}
                  />
                  <FilterSelect
                    id="visit-stock"
                    label="Laporan stok"
                    value={search.vStock}
                    onChange={(vStock) => visitPatch({ vStock })}
                    options={choices([
                      ["with", "Dengan laporan stok"],
                      ["without", "Tanpa laporan stok"],
                    ])}
                  />
                  <FilterSelect
                    id="visit-month"
                    label="Bulan pelaporan"
                    value={search.vMonth}
                    onChange={(vMonth) => visitPatch({ vMonth })}
                    options={Array.from({ length: 12 }, (_, i) => ({
                      value: String(i + 1),
                      label: String(i + 1),
                    }))}
                  />
                  <Field>
                    <FieldLabel htmlFor="visit-year">
                      Tahun pelaporan
                    </FieldLabel>
                    <Input
                      id="visit-year"
                      type="number"
                      min={1}
                      max={9999}
                      defaultValue={search.vYear}
                      key={search.vYear}
                      placeholder="Semua"
                      onBlur={(e) => visitPatch({ vYear: e.target.value })}
                    />
                  </Field>
                </FieldGroup>
                <Button
                  variant="ghost"
                  className="w-fit"
                  onClick={() =>
                    visitPatch({
                      vFrom: "",
                      vTo: "",
                      vMonth: "",
                      vYear: "",
                      vMember: "",
                      vChannel: "",
                      vStock: "",
                      vSort: "visitedAt",
                      vDirection: "desc",
                    })
                  }
                >
                  Reset filter kunjungan
                </Button>
                <VisitTable
                  outletContext
                  outletReturn={JSON.stringify(search)}
                  rows={data.visits.items}
                  filters={visitFilters}
                  filtered={
                    !!(
                      search.vFrom ||
                      search.vTo ||
                      search.vMember ||
                      search.vChannel ||
                      search.vStock ||
                      search.vMonth ||
                      search.vYear
                    )
                  }
                  loading={false}
                  onSort={sortVisit}
                />
                <NumberedPagination
                  page={data.visits.page}
                  pageSize={25}
                  pageLimit={4001}
                  total={data.visits.total}
                  count={data.visits.items.length}
                  recordLabel="kunjungan"
                  navigationLabel="Halaman riwayat kunjungan"
                  onPage={(vPage) => update({ vPage })}
                />
              </div>
            )}
            {!loading && tab === "stock" && dashboard.reports && (
              <div className="flex min-w-0 flex-col gap-4">
                <p className="text-muted-foreground text-sm">
                  Riwayat stok berdasarkan laporan Sales Force, bukan stok
                  aktual secara real-time.
                </p>
                <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field>
                    <FieldLabel htmlFor="stock-from">
                      Dari tanggal (WIB)
                    </FieldLabel>
                    <Input
                      id="stock-from"
                      type="date"
                      value={search.reportFrom ?? ""}
                      onChange={(e) =>
                        reportPatch({ reportFrom: e.target.value || undefined })
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="stock-to">
                      Sampai tanggal (WIB)
                    </FieldLabel>
                    <Input
                      id="stock-to"
                      type="date"
                      value={search.reportTo ?? ""}
                      onChange={(e) =>
                        reportPatch({ reportTo: e.target.value || undefined })
                      }
                    />
                  </Field>
                  {!own && (
                    <MemberFilter
                      id="stock-member"
                      members={data.members}
                      value={search.reportMember ?? ""}
                      onChange={(reportMember) =>
                        reportPatch({ reportMember: reportMember || undefined })
                      }
                    />
                  )}
                  <FilterSelect
                    includeAll={false}
                    id="stock-linked"
                    label="Tautan kunjungan"
                    value={search.reportLinked}
                    onChange={(reportLinked) =>
                      reportPatch({
                        reportLinked:
                          reportLinked as OutletDashboardQuery["reportLinked"],
                      })
                    }
                    options={choices([
                      ["all", "Semua laporan"],
                      ["linked", "Terkait kunjungan"],
                      ["standalone", "Laporan mandiri historis"],
                    ])}
                  />
                </FieldGroup>
                <Button
                  variant="ghost"
                  className="w-fit"
                  onClick={() =>
                    reportPatch({
                      reportFrom: undefined,
                      reportTo: undefined,
                      reportMember: undefined,
                      reportLinked: "all",
                    })
                  }
                >
                  Reset filter stok
                </Button>
                {dashboard.reports.items.length ? (
                  dashboard.reports.items.map((row) => (
                    <OutletStockRow key={`${data.scope}:${row.id}`} row={row} />
                  ))
                ) : (
                  <p className="text-muted-foreground py-6 text-sm">
                    Belum ada laporan stok yang sesuai dan dapat Anda akses.
                  </p>
                )}
                <NumberedPagination
                  page={dashboard.reports.page}
                  pageSize={25}
                  pageLimit={4001}
                  total={dashboard.reports.total}
                  count={dashboard.reports.items.length}
                  recordLabel="laporan stok"
                  navigationLabel="Halaman riwayat stok"
                  onPage={(reportPage) => update({ reportPage })}
                />
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
