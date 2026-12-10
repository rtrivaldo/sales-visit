import type { Reference } from "@sales-visit/contracts";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { accountCacheKey, api } from "@/features/auth/session";
import { useDebouncedValue } from "@/hooks/use-debounce";

const PAGE_SIZE = 25;

export function ProductCombobox({
  id,
  value,
  excluded,
  error,
  onChange,
}: {
  id: string;
  value: Reference | null;
  excluded: Set<string>;
  error?: string;
  onChange: (product: Reference) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = useDebouncedValue(query.trim());
  const scope = accountCacheKey();
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState({
    items: [] as Reference[],
    total: 0,
    loaded: 0,
    loading: false,
    failed: false,
  });

  useEffect(() => {
    const changed = () => {
      setOffset(0);
      setRetry((v) => v + 1);
    };
    window.addEventListener("product-catalog-changed", changed);
    return () => window.removeEventListener("product-catalog-changed", changed);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const controller = new AbortController();
    setResult((old) => ({
      ...(offset === 0 ? { items: [], total: 0, loaded: 0 } : old),
      loading: true,
      failed: false,
    }));
    // Cancel the previous query immediately, not only after the debounce.
    if (query.trim() === q) {
      const params = new URLSearchParams({
        view: "page",
        limit: String(PAGE_SIZE),
        offset: String(offset),
        ...(q ? { q } : {}),
      });
      void api<{ items: Reference[]; total: number }>(`/products?${params}`, {
        signal: controller.signal,
      })
        .then((page) => {
          if (!active || scope !== accountCacheKey()) return;
          setResult((old) => ({
            items: [
              ...new Map(
                [...(offset ? old.items : []), ...page.items].map((p) => [
                  p.id,
                  p,
                ])
              ).values(),
            ],
            total: page.total,
            loaded: offset + page.items.length,
            loading: false,
            failed: false,
          }));
        })
        .catch(() => {
          if (active && scope === accountCacheKey())
            setResult((old) => ({ ...old, loading: false, failed: true }));
        });
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, query, q, scope, offset, retry]);

  return (
    <Field className="min-w-0" data-invalid={!!error}>
      <FieldLabel htmlFor={id} required>
        Produk
      </FieldLabel>
      <Combobox
        items={result.items}
        value={value}
        itemToStringLabel={(p) => p.name}
        isItemEqualToValue={(a, b) => a.id === b.id}
        filter={null}
        open={open}
        inputValue={query}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setQuery("");
            setOffset(0);
          }
        }}
        onInputValueChange={(text, details) => {
          if (
            details.reason === "input-change" ||
            details.reason === "input-clear"
          ) {
            setQuery(text);
            setOffset(0);
          }
        }}
        onValueChange={(product) => {
          if (product && !excluded.has(product.id)) onChange(product);
        }}
      >
        <ComboboxTrigger
          id={id}
          aria-required="true"
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          render={
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 w-full justify-between font-normal whitespace-normal"
            />
          }
        >
          <span className="min-w-0 text-left break-words">
            {value?.name ?? "Pilih produk…"}
          </span>
        </ComboboxTrigger>
        <ComboboxContent
          className="min-w-0 motion-reduce:animate-none"
          onKeyDown={(event) => {
            // Run after the input's selection handler; never submit the Visit form.
            if (event.key === "Enter") event.preventDefault();
          }}
        >
          <ComboboxInput
            id={`${id}-search`}
            showTrigger={false}
            aria-label="Cari nama atau ID produk"
            aria-describedby={error ? `${id}-error` : undefined}
            placeholder="Cari nama atau ID produk…"
            className="min-h-11"
          />
          <div
            role="status"
            aria-live="polite"
            className="text-muted-foreground px-3 py-2 text-sm"
          >
            {result.loading
              ? "Memuat produk…"
              : result.failed
                ? "Produk belum dapat dimuat."
                : !result.items.length
                  ? "Tidak ada produk yang cocok."
                  : `${result.items.length} dari ${result.total} produk`}
          </div>
          <ComboboxList
            aria-label="Hasil pencarian produk"
            aria-busy={result.loading}
          >
            {(product: Reference) => (
              <ComboboxItem
                key={product.id}
                value={product}
                disabled={excluded.has(product.id)}
                className="min-h-11"
              >
                <span className="min-w-0 break-words">
                  {product.name}
                  <span className="text-muted-foreground block text-xs break-all">
                    ID: {product.id}
                    {excluded.has(product.id) ? " · Sudah dipilih" : ""}
                  </span>
                </span>
              </ComboboxItem>
            )}
          </ComboboxList>
          {result.failed ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 w-full"
              onClick={() => setRetry((n) => n + 1)}
            >
              Coba lagi
            </Button>
          ) : (
            result.loaded < result.total && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                disabled={result.loading}
                onClick={() => setOffset(result.loaded)}
              >
                Muat produk berikutnya
              </Button>
            )
          )}
        </ComboboxContent>
      </Combobox>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
