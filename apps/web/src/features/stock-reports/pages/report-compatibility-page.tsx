import { Link, useLoaderData } from "@tanstack/react-router";

import { OperationalPending } from "@/components/operational-state";
import { accountCacheKey, useAccount } from "@/features/auth/session";

import { StockReportCard } from "../components/stock-report-card";

// A single authorized legacy report, never a standalone list or navigation item.
// Retains access when Supervisor Outlet Directory policy forbids that outlet.
export function ReportCompatibilityPage() {
  useAccount();
  const data = useLoaderData({ from: "/dashboard/stock-reports/$reportId" });
  if (data.scope !== accountCacheKey()) return <OperationalPending />;
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <Link to="/outlets" search={{}} className="w-fit text-sm underline">
        Kembali ke Daftar Outlet
      </Link>
      <h1 className="text-2xl font-semibold">Rincian laporan historis</h1>
      <p className="text-muted-foreground text-sm">
        Anda dapat membaca laporan ini sesuai cakupan pelapor. Akses Direktori
        Outlet tetap mengikuti aturan kunjungan tim; ringkasan outlet tidak
        ditampilkan.
      </p>
      <p className="text-muted-foreground text-sm">
        Riwayat stok berdasarkan laporan Sales Force, bukan stok aktual secara
        real-time.
      </p>
      <StockReportCard report={data.report} />
    </section>
  );
}
