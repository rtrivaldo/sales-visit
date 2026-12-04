import type { NamedStockReport } from "@sales-visit/contracts";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { api, accountCacheKey } from "@/features/auth/session";

import { StockReportCard } from "./stock-report-card";

export function ReportHistory({
  visitId,
  initial,
}: {
  visitId?: string;
  initial?: NamedStockReport[];
}) {
  const scope = accountCacheKey(),
    signature = JSON.stringify(initial ?? []);
  const [retry, setRetry] = useState(0);
  const [items, setItems] = useState(initial ?? []),
    [offset, setOffset] = useState(initial?.length ?? 0);
  const [more, setMore] = useState(!initial || initial.length === 100),
    [requested, setRequested] = useState(initial ? -1 : 0),
    [busy, setBusy] = useState(!initial),
    [error, setError] = useState("");
  useEffect(() => {
    setBusy(!initial);
    setError("");
    setItems(JSON.parse(signature) as NamedStockReport[]);
    setOffset(initial?.length ?? 0);
    setMore(!initial || initial.length === 100);
    setRequested(initial ? -1 : 0);
  }, [signature, visitId, scope, initial]);
  useEffect(() => {
    if (requested < 0) return;
    let active = true;
    const controller = new AbortController();
    setBusy(true);
    setError("");
    const q = new URLSearchParams({
      view: "page",
      limit: "100",
      offset: String(requested),
      ...(visitId ? { visitId } : { unlinked: "true" }),
    });
    void api<{ items: NamedStockReport[]; total: number }>(
      `/stock-reports?${q}`,
      { signal: controller.signal }
    )
      .then((page) => {
        if (!active) return;
        setItems((old) => [
          ...old,
          ...page.items.filter((p) => !old.some((r) => r.id === p.id)),
        ]);
        setOffset(requested + page.items.length);
        setMore(requested + page.items.length < page.total);
      })
      .catch(() => {
        if (active) setError("Laporan stok belum dapat dimuat. Coba lagi.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [requested, visitId, scope, retry]);
  return (
    <section
      id={visitId ? "linked-stock" : "historical-stock"}
      aria-label={
        visitId
          ? "Laporan stok kunjungan"
          : "Laporan stok historis tanpa kunjungan"
      }
      className="flex flex-col gap-4"
    >
      <h2 className="text-lg font-semibold">
        {visitId
          ? "Laporan stok terkait"
          : "Laporan stok historis tanpa kunjungan"}
      </h2>
      {items.map((report) => (
        <StockReportCard key={report.id} report={report} />
      ))}
      {!busy && !items.length && !error && (
        <p>
          {visitId
            ? "Tidak ada laporan stok pada kunjungan ini."
            : "Tidak ada laporan stok historis tanpa kunjungan."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Memuat laporan stok…</p>}
      {more && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            if (error) setRetry((n) => n + 1);
            else setRequested(offset);
          }}
        >
          Muat laporan berikutnya
        </Button>
      )}
    </section>
  );
}
