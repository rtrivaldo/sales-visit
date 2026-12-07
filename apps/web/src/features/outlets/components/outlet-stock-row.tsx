import type { NamedStockReport, OutletStockItem } from "@sales-visit/contracts";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { ChannelBadge } from "@/components/channel-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { api, accountCacheKey } from "@/features/auth/session";
import { formatTime } from "@/lib/formatters";

export function OutletStockRow({ row }: { row: OutletStockItem }) {
  const [open, setOpen] = useState(false),
    [report, setReport] = useState<NamedStockReport | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || report) return;
    const controller = new AbortController(),
      scope = accountCacheKey();
    let active = true;
    setBusy(true);
    setError(false);
    void api<NamedStockReport>(`/stock-reports/${encodeURIComponent(row.id)}`, {
      signal: controller.signal,
    })
      .then((value) => {
        if (active && scope === accountCacheKey()) setReport(value);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, report, retry, row.id]);
  return (
    <details
      className="min-w-0 rounded-lg border"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="focus-visible:ring-ring cursor-pointer rounded-lg p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset">
        <span className="inline-flex max-w-full flex-wrap items-center gap-3 text-sm">
          <span className="font-medium">{formatTime(row.reportedAt)} WIB</span>
          <span>{row.reporter}</span>
          <span>{row.productCount.toLocaleString("id-ID")} produk</span>
          <ChannelBadge channel={row.submissionChannel} />
          <Badge variant="outline">
            {row.hasVisit
              ? row.visitId
                ? "Terkait kunjungan"
                : "Kunjungan terkait tidak dapat diakses"
              : "Laporan mandiri historis"}
          </Badge>
          <span className="text-muted-foreground">Lihat produk</span>
        </span>
      </summary>
      <div className="flex min-w-0 flex-col gap-3 border-t p-4">
        {busy && <p role="status">Memuat rincian produk…</p>}
        {error && (
          <div role="alert">
            <p>Rincian belum dapat dimuat.</p>
            <Button variant="outline" onClick={() => setRetry((v) => v + 1)}>
              Coba lagi
            </Button>
          </div>
        )}
        {report && (
          <Table aria-label="Produk dalam laporan stok">
            <TableHeader>
              <TableRow>
                <TableHead>Produk</TableHead>
                <TableHead>ID Produk</TableHead>
                <TableHead className="text-right">
                  Kuantitas dilaporkan
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.items.length ? (
                report.items.map((item) => (
                  <TableRow key={item.productId}>
                    <TableCell className="whitespace-normal">
                      {item.product?.name ?? "Nama belum tersedia"}
                    </TableCell>
                    <TableCell>{item.productId}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {item.quantity == null
                        ? "Belum tersedia"
                        : item.quantity.toLocaleString("id-ID")}
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={3}>
                    Tidak ada rincian produk yang tercatat.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
        {row.visitId && (
          <Link
            to="/visits/$visitId"
            params={{ visitId: row.visitId }}
            search={{}}
            className="text-sm underline underline-offset-4"
          >
            Lihat kunjungan terkait
          </Link>
        )}
      </div>
    </details>
  );
}
