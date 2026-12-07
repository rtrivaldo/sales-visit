import { ArrowLeftIcon } from "@phosphor-icons/react";
import { formatRupiah, visitQuestions } from "@sales-visit/contracts";
import { Link, useLoaderData, useSearch } from "@tanstack/react-router";

import { ChannelBadge } from "@/components/channel-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  detailSearch,
  type OutletDetailSearch,
} from "@/features/outlets/lib/outlet-data";
import { ReportHistory } from "@/features/stock-reports/components/report-history";
import { formatTime } from "@/lib/formatters";

export function VisitDetailPage() {
  const visit = useLoaderData({ from: "/dashboard/visits/$visitId" }),
    filters = useSearch({ from: "/dashboard/visits/$visitId" });
  let origin: OutletDetailSearch | null = null;
  try {
    if (filters.outletReturn)
      origin = detailSearch(JSON.parse(filters.outletReturn));
  } catch {
    /* malformed legacy context: return to Visits */
  }
  const outlet = visit.outlet ?? { id: visit.outletId, name: visit.outletId },
    member = visit.member ?? {
      id: visit.salesForceId,
      name: visit.salesForceId,
    };
  return (
    <>
      {filters.submitted && (
        <p role="status">Laporan kunjungan berhasil disimpan.</p>
      )}
      <Button
        nativeButton={false}
        variant="ghost"
        size="sm"
        render={
          origin ? (
            <Link
              to="/outlets/$outletId"
              params={{ outletId: visit.outletId }}
              search={origin}
            />
          ) : (
            <Link to="/visits" search={filters} />
          )
        }
      >
        <ArrowLeftIcon data-icon="inline-start" />
        {origin ? "Kembali ke riwayat outlet" : "Kembali ke kunjungan"}
      </Button>
      <header className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs break-all">
          Detail kunjungan · {visit.id}
        </p>
        <h1 className="text-2xl font-semibold">{outlet.name}</h1>
        <p className="text-muted-foreground text-sm">
          Dikunjungi oleh {member.name} · {formatTime(visit.visitedAt)} WIB
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Informasi Outlet</CardTitle>
            <CardDescription>{visit.outlet?.businessId || "—"}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to="/outlets/$outletId"
              params={{ outletId: outlet.id }}
              className="underline"
            >
              {outlet.name}
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Sales Force dan informasi kunjungan</CardTitle>
            <CardDescription>
              Petugas dan kanal pelaporan kunjungan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt>Sales Force</dt>
                <dd>{member.name}</dd>
              </div>
              <div>
                <dt>ID Sales Force</dt>
                <dd>{member.id}</dd>
              </div>
              <div>
                <dt>Kanal pelaporan</dt>
                <dd>
                  <ChannelBadge channel={visit.submissionChannel} />
                </dd>
              </div>
              <div>
                <dt>Waktu kunjungan (WIB)</dt>
                <dd>{formatTime(visit.visitedAt)}</dd>
              </div>
              <div className="col-span-2">
                <dt>Catatan</dt>
                <dd className="break-words whitespace-pre-wrap">
                  {visit.notes || "Belum ada catatan."}
                </dd>
              </div>
              <div className="col-span-2">
                <dt>Tindak lanjut</dt>
                <dd className="break-words whitespace-pre-wrap">
                  {visit.followUp || "Belum ada tindak lanjut."}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
      <section
        className="grid gap-4 sm:grid-cols-2"
        aria-label="Laporan kunjungan"
      >
        {[
          "Periode",
          "Saldo Digipos",
          "Perdana SA",
          "VF Data",
          "VF Voice",
          "Outlet Aktif",
          "Total Belanja",
        ].map((section) => (
          <Card key={section}>
            <CardHeader>
              <CardTitle>{section}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-3 text-sm">
                {visitQuestions
                  .filter(([, label]) => label.startsWith(section))
                  .map(([field, label, kind]) => {
                    const value = visit[field];
                    return (
                      <div
                        key={field}
                        className="flex flex-wrap justify-between gap-2"
                      >
                        <dt>{label}</dt>
                        <dd className="font-medium">
                          {value == null
                            ? "—"
                            : kind === "boolean"
                              ? value
                                ? "Ya"
                                : "Tidak"
                              : kind === "currency"
                                ? formatRupiah(value as number)
                                : kind === "week"
                                  ? `Minggu ${value}`
                                  : String(value)}
                        </dd>
                      </div>
                    );
                  })}
                {section === "Periode" && (
                  <>
                    <div>
                      <dt>Bulan</dt>
                      <dd>{visit.reportingMonth ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>Tahun</dt>
                      <dd>{visit.reportingYear ?? "—"}</dd>
                    </div>
                  </>
                )}
              </dl>
            </CardContent>
          </Card>
        ))}
      </section>
      <p className="text-muted-foreground text-xs">
        Nilai — berarti belum tersedia pada laporan lama.
      </p>
      <ReportHistory visitId={visit.id} initial={visit.stockReports} />
    </>
  );
}
