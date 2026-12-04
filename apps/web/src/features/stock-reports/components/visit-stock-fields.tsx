import type { Reference } from "@sales-visit/contracts";
import { useEffect, useRef, useState } from "react";

import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, accountCacheKey } from "@/features/auth/session";
import type { StockRow } from "@/features/visits/lib/visit-entry";
import { useDebouncedValue } from "@/hooks/use-debounce";

import { StockReportFields } from "./stock-report-fields";

export function VisitStockFields(props: {
  enabled: boolean;
  rows: StockRow[];
  errors: Record<string, string>;
  onToggle: () => void;
  onChange: (rows: StockRow[]) => void;
}) {
  const [search, setSearch] = useState(""),
    q = useDebouncedValue(search.trim()),
    scope = accountCacheKey();
  const [catalog, setCatalog] = useState<Reference[]>([]),
    [error, setError] = useState("");
  const selected = useRef(props.rows);
  selected.current = props.rows;
  useEffect(() => {
    if (!props.enabled) return;
    let active = true;
    const controller = new AbortController();
    setError("");
    const params = new URLSearchParams({
      view: "page",
      limit: "100",
      ...(q ? { q } : {}),
    });
    void api<{ items: Reference[] }>(`/products?${params}`, {
      signal: controller.signal,
    })
      .then((page) => {
        if (active)
          setCatalog((old) => [
            ...old.filter(
              (p) =>
                selected.current.some((r) => r.productId === p.id) &&
                !page.items.some((n) => n.id === p.id)
            ),
            ...page.items,
          ]);
      })
      .catch(() => {
        if (active)
          setError(
            "Produk belum dapat dimuat. Ubah pencarian untuk mencoba lagi."
          );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [q, scope, props.enabled]);
  return (
    <div className="flex flex-col gap-4">
      <StockReportFields {...props} catalog={catalog} />
      {props.enabled && (
        <Field>
          <FieldLabel htmlFor="visit-product-search">
            Cari produk (maksimal 100 hasil)
          </FieldLabel>
          <Input
            id="visit-product-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
          {error && <p role="alert">{error}</p>}
        </Field>
      )}
    </div>
  );
}
