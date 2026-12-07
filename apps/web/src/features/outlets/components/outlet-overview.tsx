import {
  formatRupiah,
  type OutletOverview,
  type OutletPeriod,
} from "@sales-visit/contracts";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { scheduleDays } from "@/features/visits/lib/schedule-data";
import { formatTime } from "@/lib/formatters";

const n = (v: number) => v.toLocaleString("id-ID");
const money = (v: number | null) =>
  v === null ? "Belum tersedia" : formatRupiah(v);
const average = (v: number | null) =>
  v === null
    ? "Belum tersedia"
    : new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 2,
      }).format(v);
const bucketLabel = (value: string) =>
  new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    month: "short",
    year: "numeric",
    ...(value.length === 7 ? {} : { day: "numeric" }),
  }).format(
    new Date(`${value.length === 7 ? `${value}-01` : value}T12:00:00+07:00`)
  );

export function OutletOverviewPanel({
  data,
  period,
}: {
  data: OutletOverview;
  period: OutletPeriod;
}) {
  const latest = data.latest;
  const metrics = [
    {
      label: "Total Kunjungan",
      value: n(data.totalVisits),
      description: period.label,
    },
    {
      label: "Total Belanja dilaporkan",
      value: data.purchaseOverflow
        ? "Di luar rentang angka aman"
        : money(data.totalPurchase),
      description: `${n(data.knownPurchases)} kunjungan mencatat belanja; ${n(data.missingPurchases)} belum tersedia.`,
    },
    {
      label: "Rata-rata Belanja",
      value: average(data.averagePurchase),
      description:
        "Hanya nilai tercatat, termasuk nol; dibulatkan maksimal dua desimal.",
    },
    {
      label: "Jumlah Laporan Stok",
      value: n(data.stockReports),
      description: "Termasuk laporan mandiri dalam periode terpilih.",
    },
    {
      label: "Saldo Digipos Terakhir",
      value: money(latest?.digiposBalance ?? null),
      description: latest
        ? `${formatTime(latest.visitedAt)} WIB · snapshot semua waktu, bukan saldo real-time.`
        : "Belum ada laporan kunjungan.",
    },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {metrics.map((m) => (
          <Card key={m.label} className="min-w-0 gap-0 py-4">
            <CardHeader className="gap-2 px-4">
              <CardDescription>{m.label}</CardDescription>
              <CardTitle className="text-xl break-words tabular-nums">
                {m.value}
              </CardTitle>
              <CardDescription className="text-xs">
                {m.description}
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Belanja adalah nilai yang dilaporkan, bukan pendapatan penjualan
        terverifikasi. Nilai yang belum dicatat tidak diasumsikan nol.
      </p>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Informasi operasional</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Sales Force terjadwal</dt>
                <dd>{n(data.assignedSalesForceCount)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  Hari kunjungan berulang
                </dt>
                <dd>
                  {data.weekdays.map((d) => scheduleDays[d - 1]).join(", ") ||
                    "Belum dijadwalkan"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  Kunjungan terakhir (semua waktu)
                </dt>
                <dd>
                  {latest
                    ? `${formatTime(latest.visitedAt)} WIB`
                    : "Belum pernah dikunjungi"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pelapor terakhir</dt>
                <dd>{latest?.reporter ?? "Belum tersedia"}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Aktivitas Outlet</CardTitle>
            <CardDescription>
              Snapshot dari laporan kunjungan terbaru, bukan dari jadwal atau
              jumlah laporan.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              {(
                [
                  ["CVM", latest?.cvm],
                  ["Voice", latest?.voice],
                  ["Digital", latest?.digital],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex items-center gap-2 text-sm">
                  <span>{label}</span>
                  <Badge variant={value === true ? "secondary" : "outline"}>
                    {value == null
                      ? "Belum tersedia"
                      : value
                        ? "Aktif"
                        : "Tidak aktif"}
                  </Badge>
                </div>
              ))}
            </div>
            <p className="text-muted-foreground text-xs">
              {latest
                ? `${latest.reporter} · ${formatTime(latest.visitedAt)} WIB`
                : "Belum ada laporan yang dapat Anda akses."}
            </p>
          </CardContent>
        </Card>
      </div>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Tren Total Belanja dilaporkan</CardTitle>
          <CardDescription>
            {period.trendLabel}. Hanya tanggal/bulan yang memiliki laporan;
            celah bukan nilai nol.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PurchaseTrend rows={data.trend} />
        </CardContent>
      </Card>
    </div>
  );
}
function PurchaseTrend({ rows }: { rows: OutletOverview["trend"] }) {
  if (!rows.length)
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada laporan kunjungan dalam rentang grafik.
      </p>
    );
  const max = Math.max(1, ...rows.map((r) => r.total ?? 0)),
    step = 560 / rows.length;
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <svg
        role="img"
        aria-label="Tren belanja yang dilaporkan; tabel data tersedia di bawah grafik"
        viewBox="0 0 600 190"
        className="text-primary h-48 w-full"
      >
        <title>Tren belanja yang dilaporkan</title>
        <line
          x1="20"
          y1="160"
          x2="580"
          y2="160"
          stroke="currentColor"
          opacity="0.3"
        />
        {rows.map((r, i) => {
          const x = 20 + i * step + step / 2,
            h = ((r.total ?? 0) / max) * 130;
          return (
            <g key={r.bucket}>
              <title>
                {r.bucket}:{" "}
                {r.total === null
                  ? "Belanja belum tersedia"
                  : formatRupiah(r.total)}
                ; {r.known}/{r.reports} kunjungan mencatat belanja
              </title>
              {r.total === null ? (
                <text x={x} y={150} textAnchor="middle" fill="currentColor">
                  —
                </text>
              ) : r.total === 0 ? (
                <circle
                  cx={x}
                  cy={160}
                  r={3}
                  fill="none"
                  stroke="currentColor"
                />
              ) : (
                <rect
                  x={x - step * 0.3}
                  y={160 - h}
                  width={Math.max(1, step * 0.6)}
                  height={h}
                  rx={2}
                  fill="currentColor"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="flex justify-between gap-3 text-xs" aria-hidden="true">
        <span>{bucketLabel(rows[0]!.bucket)}</span>
        <span>{bucketLabel(rows.at(-1)!.bucket)}</span>
      </div>
      <figcaption className="text-muted-foreground text-xs">
        Lingkaran pada garis dasar berarti belanja dilaporkan nol. Tanda —
        berarti nilai belum tersedia, bukan nol.
      </figcaption>
      <details>
        <summary className="focus-visible:ring-ring cursor-pointer rounded-sm text-sm underline underline-offset-4 outline-none focus-visible:ring-2">
          Lihat tabel data grafik
        </summary>
        <Table aria-label="Data tren belanja">
          <TableHeader>
            <TableRow>
              <TableHead>Tanggal/bulan WIB</TableHead>
              <TableHead>Belanja dilaporkan</TableHead>
              <TableHead>Kelengkapan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.bucket}>
                <TableCell>{bucketLabel(r.bucket)}</TableCell>
                <TableCell>
                  {r.overflow
                    ? "Di luar rentang angka aman"
                    : r.total === null
                      ? "Belum tersedia"
                      : formatRupiah(r.total)}
                </TableCell>
                <TableCell>
                  {r.known}/{r.reports} kunjungan
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </figure>
  );
}
