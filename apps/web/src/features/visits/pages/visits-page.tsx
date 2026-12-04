import {
  ArrowRightIcon,
  ClipboardTextIcon,
  MagnifyingGlassIcon,
  FileXlsIcon,
} from "@phosphor-icons/react";
import { formatRupiah, type VisitListItem } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useRef, useState } from "react";

import { ChannelBadge } from "@/components/channel-badge";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { ReadPagination } from "@/components/read-pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, ApiError, type DownloadFile } from "@/features/auth/session";
import { useAccount } from "@/features/auth/session";
import { ReportHistory } from "@/features/stock-reports/components/report-history";
import { FilterSelect } from "@/features/visits/components/filter-select";
import type { VisitFilters } from "@/features/visits/lib/filter-visits";
import { visitFilterQuery } from "@/features/visits/lib/visit-reads";

function visitContext(visit: VisitListItem) {
  return {
    outlet: visit.outlet ?? { id: visit.outletId, name: visit.outletId },
    member: visit.member ?? {
      id: visit.salesForceId,
      name: visit.salesForceId,
    },
    reports: { length: visit.stockReportCount },
  };
}
import { formatTime } from "@/lib/formatters";

export function VisitsPage() {
  const own = useAccount()?.role === "sales_force";
  const filters = useSearch({ from: "/dashboard/visits" });
  const navigate = useNavigate({ from: "/visits" });
  const data = useLoaderData({ from: "/dashboard/visits" });
  const results = data.items;
  const [exporting, setExporting] = useState(false),
    [exportMessage, setExportMessage] = useState("");
  const [searchReset, setSearchReset] = useState(0);
  const exportBusy = useRef(false);
  const exportExcel = async () => {
    if (exportBusy.current) return;
    setExportMessage("");
    if (!data.total) {
      setExportMessage(
        "Tidak ada laporan kunjungan yang sesuai dengan filter."
      );
      return;
    }
    exportBusy.current = true;
    setExporting(true);
    try {
      const file = await api<DownloadFile>(
        `/visits/export.xlsx?${visitFilterQuery(filters)}`,
        {},
        "download"
      );
      if (
        !file.blob.size ||
        !file.blob.type.startsWith(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
      )
        throw new Error("Invalid Excel response");
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.filename;
      try {
        document.body.append(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setExportMessage("Laporan kunjungan berhasil diekspor.");
    } catch (error) {
      const detail =
        error instanceof ApiError
          ? (error.details as { error?: string } | null)
          : null;
      setExportMessage(
        detail?.error ??
          "Ekspor belum berhasil. Periksa koneksi lalu coba lagi."
      );
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  };
  const update = (key: keyof VisitFilters, value: string) =>
    void navigate({
      search: (previous: VisitFilters) => ({
        ...previous,
        offset: "",
        [key]: value,
      }),
      replace: true,
      resetScroll: false,
    });
  const reset = () => {
    setSearchReset((value) => value + 1);
    void navigate({ search: {}, replace: true, resetScroll: false });
  };
  const filtered = Object.values(filters).some(Boolean);
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs font-medium tracking-widest uppercase">
          Kegiatan lapangan
        </p>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          Kunjungan
        </h1>
        <p className="text-muted-foreground max-w-2xl text-sm">
          Tinjau kunjungan Outlet yang dilaporkan Sales Force melalui Dashboard
          Web dan Telegram Bot.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={exporting}
          aria-busy={exporting}
          onClick={() => void exportExcel()}
        >
          <FileXlsIcon data-icon="inline-start" />
          {exporting ? "Mengekspor…" : "Export Excel"}
        </Button>
        {own && (
          <Button
            nativeButton={false}
            render={<Link to="/visits/new" search={{}} />}
          >
            Buat Laporan Kunjungan
          </Button>
        )}
      </div>
      {exportMessage && <p role="status">{exportMessage}</p>}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Aktivitas kunjungan</CardTitle>
            <Badge variant="secondary">
              {data.total.toLocaleString("id-ID")} kunjungan
            </Badge>
          </div>
          <CardDescription>Data operasional · Waktu dalam WIB</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="visit-search" className="sr-only">
                Cari kunjungan
              </FieldLabel>
              <InputGroup>
                <DebouncedSearchInput
                  key={searchReset}
                  grouped
                  id="visit-search"
                  placeholder="Cari ID / nama outlet, ID kunjungan, atau catatan…"
                  value={filters.q}
                  onValueChange={(value) => update("q", value)}
                />
                <InputGroupAddon>
                  <MagnifyingGlassIcon />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {(
                [
                  {
                    key: "member",
                    title: "ID Sales Force",
                    page: data.members,
                  },
                  { key: "outlet", title: "ID Outlet", page: data.outlets },
                ] as const
              )
                .filter(({ key }) => !own || key !== "member")
                .map(({ key, title, page }) => (
                  <Field key={key}>
                    <FieldLabel htmlFor={key}>{title}</FieldLabel>
                    <Input
                      id={key}
                      list={`${key}-options`}
                      value={filters[key]}
                      onChange={(event) => update(key, event.target.value)}
                      placeholder="Semua"
                    />
                    <datalist id={`${key}-options`}>
                      {page.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </datalist>
                    <p className="text-muted-foreground text-xs">
                      Saran {page.items.length} dari {page.total}. ID lain dapat
                      diketik dari direktori.
                    </p>
                  </Field>
                ))}
              <FilterSelect
                id="channel"
                label="Kanal pelaporan"
                value={filters.channel}
                onChange={(value) => update("channel", value)}
                options={[
                  { value: "web", label: "Dashboard Web" },
                  { value: "telegram", label: "Telegram Bot" },
                ]}
              />
              <FilterSelect
                id="stock"
                label="Laporan stok"
                value={filters.stock}
                onChange={(value) => update("stock", value)}
                options={[
                  { value: "with", label: "Dengan laporan stok" },
                  { value: "without", label: "Tanpa laporan stok" },
                ]}
              />
              <FilterSelect
                id="reportingWeek"
                label="Periode laporan"
                value={filters.reportingWeek}
                onChange={(value) => update("reportingWeek", value)}
                options={[1, 2, 3, 4].map((week) => ({
                  value: String(week),
                  label: `Minggu ke-${week}`,
                }))}
              />
              <FilterSelect
                id="reportingMonth"
                label="Bulan laporan"
                value={filters.reportingMonth}
                onChange={(value) => update("reportingMonth", value)}
                options={Array.from({ length: 12 }, (_, i) => ({
                  value: String(i + 1),
                  label: new Intl.DateTimeFormat("id-ID", {
                    month: "long",
                    timeZone: "Asia/Jakarta",
                  }).format(
                    new Date(Date.UTC(new Date().getUTCFullYear(), i, 15))
                  ),
                }))}
              />
              <Field>
                <FieldLabel htmlFor="reportingYear">Tahun laporan</FieldLabel>
                <Input
                  id="reportingYear"
                  key={filters.reportingYear}
                  inputMode="numeric"
                  defaultValue={filters.reportingYear}
                  onBlur={(event) =>
                    update("reportingYear", event.target.value)
                  }
                  placeholder="Semua"
                />
              </Field>
              {(
                [
                  ["dateFrom", "Dari tanggal (WIB)"],
                  ["dateTo", "Sampai tanggal (WIB)"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key}>
                  <FieldLabel htmlFor={key}>{label}</FieldLabel>
                  <Input
                    id={key}
                    type="date"
                    value={filters[key]}
                    min={key === "dateTo" ? filters.dateFrom : undefined}
                    max={key === "dateFrom" ? filters.dateTo : undefined}
                    onChange={(e) => update(key, e.target.value)}
                  />
                </Field>
              ))}
              <Field className="sm:col-span-2 xl:col-span-1">
                <FieldLabel htmlFor="date">Tanggal kunjungan (WIB)</FieldLabel>
                <Input
                  id="date"
                  type="date"
                  value={filters.date}
                  onChange={(event) => update("date", event.target.value)}
                />
              </Field>
            </div>
          </FieldGroup>
          <div className="flex min-h-8 items-center justify-between gap-2">
            <p role="status" className="text-muted-foreground text-xs">
              Menampilkan {results.length} dari {data.total} kunjungan · Terbaru
              dahulu
            </p>
            {filtered && (
              <Button variant="ghost" size="sm" onClick={reset}>
                Hapus filter
              </Button>
            )}
          </div>
          {results.length === 0 ? (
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
              <Button variant="outline" onClick={reset}>
                Hapus filter
              </Button>
            </Empty>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Outlet / kunjungan</TableHead>
                      <TableHead>Sales Force</TableHead>
                      <TableHead>Waktu kunjungan</TableHead>
                      <TableHead>Saldo Digipos</TableHead>
                      <TableHead>Periode / Total Belanja</TableHead>
                      <TableHead>Kanal pelaporan</TableHead>
                      <TableHead>Laporan stok</TableHead>
                      <TableHead>
                        <span className="sr-only">Detail</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {results.map((visit) => {
                      const { outlet, member, reports } = visitContext(visit);
                      return (
                        <TableRow key={visit.id}>
                          <TableCell>
                            <Link
                              className="font-medium underline-offset-4 hover:underline"
                              to="/visits/$visitId"
                              params={{ visitId: visit.id }}
                              search={filters}
                            >
                              {outlet.name}
                            </Link>
                            <span className="text-muted-foreground mt-1 block text-xs">
                              {visit.id} ·{" "}
                              {visit.outlet?.businessId ?? visit.outletId}
                            </span>
                          </TableCell>
                          <TableCell>{member.name}</TableCell>
                          <TableCell className="tabular-nums">
                            {formatTime(visit.visitedAt)}
                          </TableCell>
                          <TableCell>
                            {visit.digiposBalance === undefined
                              ? "—"
                              : formatRupiah(visit.digiposBalance)}
                          </TableCell>
                          <TableCell>
                            {visit.reportingWeek === undefined
                              ? "—"
                              : `Minggu ke-${visit.reportingWeek} · ${visit.reportingMonth}/${visit.reportingYear}`}
                            <br />
                            {visit.totalPurchase === undefined
                              ? "—"
                              : formatRupiah(visit.totalPurchase)}
                          </TableCell>
                          <TableCell>
                            <ChannelBadge channel={visit.submissionChannel} />
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={reports.length ? "secondary" : "outline"}
                            >
                              {reports.length
                                ? `${reports.length} laporan`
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
                                  search={filters}
                                  aria-label={`Lihat kunjungan ${visit.id}`}
                                />
                              }
                            >
                              Lihat Detail{" "}
                              <ArrowRightIcon data-icon="inline-end" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-col gap-3 md:hidden">
                {results.map((visit) => {
                  const { outlet, member, reports } = visitContext(visit);
                  return (
                    <Link
                      key={visit.id}
                      to="/visits/$visitId"
                      params={{ visitId: visit.id }}
                      search={filters}
                      className="focus-visible:outline-ring flex flex-col gap-3 rounded-lg border p-4 focus-visible:outline-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{outlet.name}</span>
                        <ArrowRightIcon aria-hidden="true" />
                      </div>
                      <div className="text-muted-foreground text-xs">
                        {visit.id} · {formatTime(visit.visitedAt)} WIB
                      </div>
                      <p className="text-sm">
                        {member.name} ·{" "}
                        {visit.outlet?.businessId ?? visit.outletId}
                      </p>
                      <p className="text-sm">
                        Saldo Digipos:{" "}
                        {visit.digiposBalance === undefined
                          ? "—"
                          : formatRupiah(visit.digiposBalance)}
                      </p>
                      <p className="text-sm">
                        {visit.reportingWeek === undefined
                          ? "Periode: —"
                          : `Minggu ke-${visit.reportingWeek} · ${visit.reportingMonth}/${visit.reportingYear}`}{" "}
                        ·{" "}
                        {visit.totalPurchase === undefined
                          ? "Belanja: —"
                          : formatRupiah(visit.totalPurchase)}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <ChannelBadge channel={visit.submissionChannel} />
                        <Badge variant="secondary">
                          {reports.length} laporan stok
                        </Badge>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </>
          )}
          <ReadPagination
            offset={Number(filters.offset || 0)}
            count={results.length}
            total={data.total}
            onChange={(offset) => update("offset", String(offset))}
          />
          <p className="text-muted-foreground flex items-start gap-2 text-xs">
            <ClipboardTextIcon className="size-4 shrink-0" />
            Laporan stok bersifat opsional dan mencatat jumlah pada waktu
            pelaporan, bukan stok terkini.
          </p>
        </CardContent>
      </Card>
      <ReportHistory />
    </>
  );
}
