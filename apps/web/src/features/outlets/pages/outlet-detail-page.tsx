import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useState } from "react";

import { ChannelBadge } from "@/components/channel-badge";
import { OperationalPending } from "@/components/operational-state";
import { ReadPagination } from "@/components/read-pagination";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { accountCacheKey, useAccount } from "@/features/auth/session";
import { StockReportCard } from "@/features/stock-reports/components/stock-report-card";
import { formatTime } from "@/lib/formatters";

import { OutletDelete } from "../management/delete-dialog";
import { OutletEditor } from "../management/editor";
import { OutletOutcome } from "../management/mutation";

export function OutletDetailPage() {
  const account = useAccount();
  const [message, setMessage] = useState("");
  const { outlet, managed, visits, stockReports, scope } = useLoaderData({
    from: "/dashboard/outlets/$outletId",
  });
  const search = useSearch({ from: "/dashboard/outlets/$outletId" });
  const navigate = useNavigate({ from: "/outlets/$outletId" });
  if (scope !== accountCacheKey()) return <OperationalPending />;
  const update = (key: "visitOffset" | "reportOffset", offset: number) =>
    void navigate({ search: { ...search, [key]: offset }, resetScroll: false });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          nativeButton={false}
          variant="ghost"
          render={<Link to="/outlets" search={{}} />}
        >
          Kembali ke Outlet
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs break-all">
          Detail Outlet · {outlet.businessId ?? "ID bisnis belum tersedia"}
        </p>
        <h1
          id="outlet-title"
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight md:text-3xl"
        >
          {outlet.name}
        </h1>
      </div>
      {isAdministrator(account?.role) && managed && (
        <>
          <div className="flex flex-wrap items-start gap-2">
            <OutletEditor row={managed} onMessage={setMessage} />
            <OutletDelete row={managed} onMessage={setMessage} />
          </div>
          <p role="status" aria-live="polite">
            {message}
          </p>
          <OutletOutcome onMessage={setMessage} />
        </>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Informasi Outlet</CardTitle>
          <CardDescription>Identitas bisnis dari master data.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">ID bisnis</dt>
              <dd>{outlet.businessId ?? "Belum tersedia"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">No. RS</dt>
              <dd>{outlet.noRs ?? "Belum tersedia"}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
      {account?.role === "sales_force" && (
        <Card>
          <CardHeader>
            <CardTitle>Jadwal & aktivitas Outlet</CardTitle>
            <CardDescription>
              Aktivitas dari laporan terbaru milik Anda, bukan asumsi dari
              jumlah kunjungan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p>
              Jadwal:{" "}
              {outlet.scheduleWeekdays
                ?.map(
                  (day) =>
                    [
                      "Senin",
                      "Selasa",
                      "Rabu",
                      "Kamis",
                      "Jumat",
                      "Sabtu",
                      "Minggu",
                    ][day - 1]
                )
                .join(", ") || "Belum dijadwalkan"}
            </p>
            <p>
              CVM:{" "}
              {outlet.activity?.cvm == null
                ? "—"
                : outlet.activity.cvm
                  ? "Y"
                  : "N"}{" "}
              · Voice:{" "}
              {outlet.activity?.voice == null
                ? "—"
                : outlet.activity.voice
                  ? "Y"
                  : "N"}{" "}
              · Digital:{" "}
              {outlet.activity?.digital == null
                ? "—"
                : outlet.activity.digital
                  ? "Y"
                  : "N"}
            </p>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Riwayat kunjungan</CardTitle>
          <CardDescription>
            Terbaru dahulu · WIB · Sesuai akses Anda.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {visits.items.length ? (
            <ul className="divide-y">
              {visits.items.map((visit) => (
                <li
                  key={visit.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link
                      to="/visits/$visitId"
                      params={{ visitId: visit.id }}
                      search={{}}
                      className="font-medium break-all underline-offset-4 hover:underline"
                    >
                      {visit.id}
                    </Link>
                    <span className="text-muted-foreground text-sm">
                      {visit.member?.name ?? visit.salesForceId} ·{" "}
                      {formatTime(visit.visitedAt)} WIB
                    </span>
                  </div>
                  <ChannelBadge channel={visit.submissionChannel} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  Belum ada kunjungan yang dapat Anda akses
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
          <ReadPagination
            offset={search.visitOffset}
            count={visits.items.length}
            total={visits.total}
            onChange={(offset) => update("visitOffset", offset)}
          />
        </CardContent>
      </Card>
      <section
        aria-labelledby="outlet-reports-title"
        className="flex flex-col gap-4"
      >
        <h2 id="outlet-reports-title" className="text-lg font-semibold">
          Riwayat laporan stok
        </h2>
        <p className="text-muted-foreground text-sm">
          Sesuai pelapor yang dapat Anda akses, termasuk laporan mandiri. Bukan
          stok terkini.
        </p>
        {stockReports.items.length ? (
          stockReports.items.map((report) => (
            <StockReportCard key={report.id} report={report} />
          ))
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                Belum ada laporan stok yang dapat Anda akses
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
        <ReadPagination
          offset={search.reportOffset}
          count={stockReports.items.length}
          total={stockReports.total}
          onChange={(offset) => update("reportOffset", offset)}
        />
      </section>
    </>
  );
}
