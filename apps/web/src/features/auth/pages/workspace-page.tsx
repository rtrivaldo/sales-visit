import {
  formatCount,
  formatProgress,
  formatRupiah,
} from "@sales-visit/contracts";
import { useLoaderData, Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { formatTime, formatBusinessDate } from "@/lib/formatters";

export function WorkspacePage() {
  const { summary: s, schedules } = useLoaderData({
    from: "/dashboard/workspace",
  });
  const metrics = [
    ["Outlet terjadwal", formatCount(s.assignedOutlets)],
    ["Jadwal hari ini", formatCount(s.today.scheduled)],
    ["Selesai hari ini", formatCount(s.today.completed)],
    ["Belum Visit", formatCount(s.today.remaining)],
    ["Progress hari ini", formatProgress(s.today.percentage)],
    ["Kunjungan bulan ini", formatCount(s.month.visits)],
    ["Outlet unik dikunjungi bulan ini", formatCount(s.month.outlets)],
    [
      "Total Belanja bulan ini",
      s.month.totalPurchase === null
        ? "Belum tersedia"
        : formatRupiah(s.month.totalPurchase),
    ],
    ["Outlet aktif CVM", formatCount(s.activity.cvm)],
    ["Outlet aktif Voice", formatCount(s.activity.voice)],
    ["Outlet aktif Digital", formatCount(s.activity.digital)],
  ];
  return (
    <section className="flex flex-col gap-5">
      <header>
        <div>
          <h1 className="text-2xl font-semibold">Dashboard Sales Force</h1>
          <p className="text-muted-foreground">
            {s.name} · {s.salesForceId} · {formatBusinessDate(s.period.today)}{" "}
            WIB
          </p>
        </div>
      </header>
      <div className="flex flex-wrap gap-2">
        <Button
          nativeButton={false}
          render={<Link to="/visits/new" search={{}} />}
        >
          Buat Laporan Kunjungan
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link to="/schedules" search={{}} />}
        >
          Jadwal Kunjungan
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link to="/visits" search={{}} />}
        >
          Daftar Kunjungan
        </Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link to="/outlets" search={{}} />}
        >
          Daftar Outlet
        </Button>
      </div>
      {s.readOnly && (
        <p role="status">Demo Mode hanya baca. Laporan tidak dapat disimpan.</p>
      )}
      <div className="flex flex-col gap-2">
        <label htmlFor="today-progress">
          Penyelesaian outlet terjadwal hari ini:{" "}
          {formatProgress(s.today.percentage)}
        </label>
        <progress
          id="today-progress"
          className="accent-primary h-3 w-full"
          max={100}
          value={s.today.percentage}
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Jadwal kunjungan hari ini</CardTitle>
          <CardDescription>
            Outlet yang ditugaskan kepada Anda · WIB
          </CardDescription>
        </CardHeader>
        <CardContent>
          {schedules.items.length ? (
            <ul className="flex flex-col gap-3">
              {schedules.items.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {r.outletBusinessId ?? r.outletId} — {r.outletName}
                  </span>
                  {r.completedVisitId ? (
                    <Link
                      className="underline"
                      to="/visits/$visitId"
                      params={{ visitId: r.completedVisitId }}
                      search={{}}
                    >
                      Lihat Detail
                    </Link>
                  ) : (
                    <Link
                      className="underline"
                      to="/visits/new"
                      search={{ outlet: r.outletId }}
                    >
                      Buat Laporan
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Tidak ada jadwal hari ini.</p>
          )}
          {schedules.next && (
            <Link className="underline" to="/schedules" search={{}}>
              Lihat semua jadwal
            </Link>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([title, value]) => (
          <Card key={title}>
            <CardHeader>
              <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-semibold">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {!!s.month.missingPurchaseReports && (
        <p className="text-muted-foreground">
          Belanja belum tersedia pada {s.month.missingPurchaseReports} laporan
          lama. Total hanya mencakup nilai yang dilaporkan.
        </p>
      )}
      {!!s.activity.unknown && (
        <p className="text-muted-foreground">
          Status aktivitas belum tersedia untuk {s.activity.unknown} outlet.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Kunjungan terbaru</CardTitle>
            <CardDescription>
              Laporan Web dan Telegram milik Anda.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {s.recentVisits.length ? (
              <ul className="flex flex-col gap-3">
                {s.recentVisits.map((v) => (
                  <li key={v.id}>
                    <Link
                      to="/visits/$visitId"
                      params={{ visitId: v.id }}
                      search={{}}
                      className="underline"
                    >
                      {v.outlet?.name ?? v.outletId}
                    </Link>
                    <p className="text-muted-foreground text-sm">
                      {formatTime(v.visitedAt)} WIB · {v.submissionChannel}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Belum ada kunjungan.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Laporan stok terbaru</CardTitle>
            <CardDescription>
              {s.stock.today} hari ini · {s.stock.month} bulan ini.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {s.recentStock.length ? (
              <ul className="flex flex-col gap-3">
                {s.recentStock.map((r) => (
                  <li key={r.id}>
                    {r.visitId ? (
                      <Link
                        to="/visits/$visitId"
                        params={{ visitId: r.visitId }}
                        className="underline"
                      >
                        {r.outlet?.name ?? r.outletId}
                      </Link>
                    ) : (
                      <Link
                        to="/stock-reports/$reportId"
                        params={{ reportId: r.id }}
                        className="underline"
                      >
                        {r.outlet?.name ?? r.outletId}
                      </Link>
                    )}
                    <p className="text-muted-foreground text-sm">
                      {formatTime(r.reportedAt)} WIB
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Belum ada laporan stok.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
