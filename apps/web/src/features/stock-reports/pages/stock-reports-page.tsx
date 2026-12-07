import { Link } from "@tanstack/react-router";

import { useAccount, accountCacheKey } from "@/features/auth/session";

import { ReportHistory } from "../components/report-history";

export function StockReportsPage() {
  useAccount();
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          Laporan Stok
        </h1>
        <p className="text-muted-foreground text-sm">
          Riwayat laporan stok tanpa tautan kunjungan sesuai cakupan akses Anda.
        </p>
        <Link
          to="/visits"
          search={{}}
          className="text-sm underline underline-offset-4"
        >
          Laporan terkait kunjungan tersedia di detail kunjungan.
        </Link>
      </header>
      <ReportHistory key={accountCacheKey()} />
    </section>
  );
}
