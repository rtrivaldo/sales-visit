import {
  ClipboardTextIcon,
  MagnifyingGlassIcon,
  FileXlsIcon,
} from "@phosphor-icons/react";
import { VISIT_PAGE_SIZE, VISIT_MAX_OFFSET } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
  useRouterState,
} from "@tanstack/react-router";
import { useRef, useState } from "react";

import { NumberedPagination } from "@/components/data-table-controls";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { OperationalPending } from "@/components/operational-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import {
  api,
  ApiError,
  accountCacheKey,
  useAccount,
  type DownloadFile,
} from "@/features/auth/session";
import { ReportHistory } from "@/features/stock-reports/components/report-history";
import { FilterSelect } from "@/features/visits/components/filter-select";
import { VisitTable } from "@/features/visits/components/visit-table";
import {
  validateVisitSearch,
  type VisitFilters,
} from "@/features/visits/lib/filter-visits";
import { visitFilterQuery } from "@/features/visits/lib/visit-reads";

export function VisitsPage() {
  const own = useAccount()?.role === "sales_force";
  const filters = validateVisitSearch(useSearch({ from: "/dashboard/visits" }));
  const navigate = useNavigate({ from: "/visits" });
  const data = useLoaderData({ from: "/dashboard/visits" });
  const loading = useRouterState({ select: (state) => state.isLoading });
  const requested = useRouterState({
    select: (state) => state.location.search,
  });
  const requestedFilters = validateVisitSearch(requested);
  const results = data.items;
  const [exporting, setExporting] = useState(false),
    [exportMessage, setExportMessage] = useState("");
  const [searchReset, setSearchReset] = useState(0);
  const exportBusy = useRef(false);
  if (data.scope !== accountCacheKey()) return <OperationalPending />;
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
      // Filters only: list sort/offset must never alter the export contract.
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
      const url = URL.createObjectURL(file.blob),
        anchor = document.createElement("a");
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
  const filtered =
    Object.entries(filters).some(
      ([key, value]) =>
        !["sort", "direction", "offset"].includes(key) && !!value
    ) ||
    filters.sort !== "visitedAt" ||
    filters.direction !== "desc";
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
          disabled={exporting || loading}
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
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Aktivitas kunjungan</CardTitle>
            <Badge variant="secondary">
              {data.total.toLocaleString("id-ID")} kunjungan
            </Badge>
          </div>
          <CardDescription>Data operasional · Waktu dalam WIB</CardDescription>
        </CardHeader>
        <CardContent
          className="flex min-w-0 flex-col gap-5"
          aria-busy={loading}
        >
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
                  maxLength={200}
                  placeholder="Cari ID / nama outlet, ID kunjungan, atau catatan…"
                  value={requestedFilters.q}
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
                      value={requestedFilters[key]}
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
                value={requestedFilters.channel}
                onChange={(value) => update("channel", value)}
                options={[
                  { value: "web", label: "Dashboard Web" },
                  { value: "telegram", label: "Telegram Bot" },
                ]}
              />
              <FilterSelect
                id="stock"
                label="Laporan stok"
                value={requestedFilters.stock}
                onChange={(value) => update("stock", value)}
                options={[
                  { value: "with", label: "Dengan laporan stok" },
                  { value: "without", label: "Tanpa laporan stok" },
                ]}
              />
              <FilterSelect
                id="reportingWeek"
                label="Periode laporan"
                value={requestedFilters.reportingWeek}
                onChange={(value) => update("reportingWeek", value)}
                options={[1, 2, 3, 4].map((week) => ({
                  value: String(week),
                  label: `Minggu ke-${week}`,
                }))}
              />
              <FilterSelect
                id="reportingMonth"
                label="Bulan laporan"
                value={requestedFilters.reportingMonth}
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
                  key={requestedFilters.reportingYear}
                  inputMode="numeric"
                  defaultValue={requestedFilters.reportingYear}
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
                    value={requestedFilters[key]}
                    min={
                      key === "dateTo" ? requestedFilters.dateFrom : undefined
                    }
                    max={
                      key === "dateFrom" ? requestedFilters.dateTo : undefined
                    }
                    onChange={(event) => update(key, event.target.value)}
                  />
                </Field>
              ))}
              <Field className="sm:col-span-2 xl:col-span-1">
                <FieldLabel htmlFor="date">Tanggal kunjungan (WIB)</FieldLabel>
                <Input
                  id="date"
                  type="date"
                  value={requestedFilters.date}
                  onChange={(event) => update("date", event.target.value)}
                />
              </Field>
            </div>
          </FieldGroup>
          {filtered && (
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" onClick={reset}>
                Hapus filter
              </Button>
            </div>
          )}
          <VisitTable
            rows={results}
            filters={{
              ...filters,
              offset: data.offset ? String(data.offset) : "",
            }}
            loading={loading}
            filtered={filtered}
            onSort={(sort) =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  sort,
                  direction:
                    previous.sort === sort && previous.direction === "asc"
                      ? "desc"
                      : "asc",
                  offset: "",
                }),
                resetScroll: false,
              })
            }
          />
          <NumberedPagination
            page={data.offset / VISIT_PAGE_SIZE + 1}
            pageSize={VISIT_PAGE_SIZE}
            total={data.total}
            count={results.length}
            recordLabel="kunjungan"
            navigationLabel="Halaman kunjungan"
            pageLimit={VISIT_MAX_OFFSET / VISIT_PAGE_SIZE + 1}
            onPage={(page) =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  offset: String((page - 1) * VISIT_PAGE_SIZE),
                }),
                resetScroll: false,
              })
            }
          />
          {data.total > VISIT_MAX_OFFSET + VISIT_PAGE_SIZE && (
            <p className="text-muted-foreground text-xs">
              Batas penelusuran 100.000 offset. Persempit filter untuk
              menjangkau hasil lainnya.
            </p>
          )}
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
