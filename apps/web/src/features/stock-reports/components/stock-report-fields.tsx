import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { EntryErrors, StockRow } from "@/features/visits/lib/visit-entry";

import { ProductCombobox } from "./product-combobox";

export function StockReportFields({
  standalone = false,
  enabled,
  rows,
  errors,
  onToggle,
  onChange,
}: {
  standalone?: boolean;
  enabled: boolean;
  rows: StockRow[];
  errors: EntryErrors;
  onToggle: () => void;
  onChange: (rows: StockRow[]) => void;
}) {
  const focusAfterChange = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusAfterChange.current) {
      document.getElementById(focusAfterChange.current)?.focus();
      focusAfterChange.current = null;
    }
  }, [rows]);
  const update = (id: string, patch: Partial<StockRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const selected = new Set(
    rows.filter((row) => row.productId).map((row) => row.productId)
  );
  const quantity = rows.reduce((sum, row) => {
    const valid =
      row.productId &&
      /^\d+$/.test(row.quantity) &&
      Number.isSafeInteger(Number(row.quantity));
    return valid ? sum + BigInt(row.quantity) : sum;
  }, 0n);
  return (
    <FieldSet className="min-w-0">
      <FieldLegend>
        {standalone ? "Produk yang dilaporkan" : "Laporan Stok (opsional)"}
      </FieldLegend>
      <FieldDescription>
        Kunjungan boleh dicatat tanpa laporan stok. Jumlah yang dilaporkan
        adalah pengamatan, bukan stok terkini.
      </FieldDescription>
      {!standalone && (
        <Field orientation="horizontal">
          <Checkbox
            id="include-stock"
            checked={enabled}
            onCheckedChange={onToggle}
          />
          <FieldLabel htmlFor="include-stock">Sertakan laporan stok</FieldLabel>
        </Field>
      )}
      {enabled && (
        <FieldGroup>
          {rows.map((row, index) => (
            <FieldSet key={row.id} className="min-w-0 rounded-lg border p-4">
              <FieldLegend variant="label">Produk {index + 1}</FieldLegend>
              <FieldGroup className="sm:flex-row sm:items-start">
                <ProductCombobox
                  id={`product-${row.id}`}
                  value={
                    row.product ??
                    (row.productId
                      ? { id: row.productId, name: row.productId }
                      : null)
                  }
                  excluded={
                    new Set(
                      rows
                        .filter(
                          (other) => other.id !== row.id && other.productId
                        )
                        .map((other) => other.productId)
                    )
                  }
                  error={errors[`${row.id}.product`]}
                  onChange={(product) =>
                    update(row.id, { productId: product.id, product })
                  }
                />
                <Field
                  className="sm:max-w-40"
                  data-invalid={!!errors[`${row.id}.quantity`]}
                >
                  <FieldLabel htmlFor={`quantity-${row.id}`} required>
                    Jumlah
                  </FieldLabel>
                  <Input
                    id={`quantity-${row.id}`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    required
                    value={row.quantity}
                    onChange={(event) =>
                      update(row.id, { quantity: event.target.value })
                    }
                    aria-invalid={!!errors[`${row.id}.quantity`]}
                    aria-describedby={
                      errors[`${row.id}.quantity`]
                        ? `quantity-${row.id}-error`
                        : undefined
                    }
                  />
                  {errors[`${row.id}.quantity`] && (
                    <FieldError id={`quantity-${row.id}-error`}>
                      {errors[`${row.id}.quantity`]}
                    </FieldError>
                  )}
                </Field>
              </FieldGroup>
              <Button
                type="button"
                variant="ghost"
                className="self-start"
                onClick={() => {
                  const next = rows[index + 1] ?? rows[index - 1];
                  focusAfterChange.current = next
                    ? `product-${next.id}`
                    : "add-stock-product";
                  onChange(rows.filter((item) => item.id !== row.id));
                }}
                aria-label={`Hapus produk ${index + 1}`}
              >
                <TrashIcon data-icon="inline-start" /> Hapus produk
              </Button>
            </FieldSet>
          ))}
          <p role="status" className="text-muted-foreground text-sm">
            {selected.size} produk dipilih · Total jumlah valid:{" "}
            {quantity.toLocaleString("id-ID")}
          </p>
          {errors.rows && <FieldError>{errors.rows}</FieldError>}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            id="add-stock-product"
            disabled={rows.length >= 100}
            onClick={() => {
              const id = crypto.randomUUID();
              focusAfterChange.current = `product-${id}`;
              onChange([...rows, { id, productId: "", quantity: "" }]);
            }}
          >
            <PlusIcon data-icon="inline-start" /> Tambah produk
          </Button>
          <FieldDescription>
            Isi bilangan bulat nol atau lebih. Setiap produk hanya boleh dipilih
            sekali. Total hanya menjumlahkan baris dengan produk terpilih dan
            jumlah valid; kolom kosong tidak dianggap nol.
          </FieldDescription>
        </FieldGroup>
      )}
    </FieldSet>
  );
}
