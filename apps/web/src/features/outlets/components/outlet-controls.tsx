import type { ReadPage, Reference } from "@sales-visit/contracts";

import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FilterSelect } from "@/features/visits/components/filter-select";

export const choices = (items: [string, string][]) =>
  items.map(([value, label]) => ({ value, label }));

export function MemberFilter({
  id,
  value,
  onChange,
  members,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  members: ReadPage<Reference>;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Sales Force</FieldLabel>
      <Input
        id={id}
        list={`${id}-options`}
        placeholder="Semua Sales Force"
        defaultValue={value}
        key={value}
        maxLength={200}
        onBlur={(e) => {
          if (e.target.value !== value) onChange(e.target.value);
        }}
      />
      <datalist id={`${id}-options`}>
        {members.items.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </datalist>
      <p className="text-muted-foreground text-xs">
        Pilih saran atau ketik ID Sales Force sesuai akses.
      </p>
    </Field>
  );
}
export function PeriodControl({
  value,
  month,
  year,
  onChange,
  all = false,
}: {
  value: string;
  month?: number;
  year?: number;
  onChange: (patch: {
    period: "current" | "previous" | "custom" | "all";
    month?: number;
    year?: number;
  }) => void;
  all?: boolean;
}) {
  const now = new Date(Date.now() + 7 * 3600000),
    m = month ?? now.getUTCMonth() + 1,
    y = year ?? now.getUTCFullYear();
  return (
    <FieldGroup className="grid gap-4 sm:grid-cols-3">
      <FilterSelect
        includeAll={false}
        id="outlet-period"
        label="Periode kunjungan (WIB)"
        value={value}
        onChange={(v) =>
          onChange({
            period: v as "current" | "previous" | "custom" | "all",
            ...(v === "custom"
              ? { month: m, year: y }
              : { month: undefined, year: undefined }),
          })
        }
        options={choices([
          ["current", "Bulan ini"],
          ["previous", "Bulan lalu"],
          ["custom", "Pilih bulan dan tahun"],
          ...(all ? ([["all", "Semua waktu"]] as [string, string][]) : []),
        ])}
      />
      {value === "custom" && (
        <>
          <FilterSelect
            includeAll={false}
            id="outlet-month"
            label="Bulan"
            value={String(m)}
            onChange={(v) =>
              onChange({ period: "custom", month: Number(v), year: y })
            }
            options={Array.from({ length: 12 }, (_, i) => ({
              value: String(i + 1),
              label: new Intl.DateTimeFormat("id-ID", { month: "long" }).format(
                new Date(2026, i, 1)
              ),
            }))}
          />
          <Field>
            <FieldLabel htmlFor="outlet-year">Tahun</FieldLabel>
            <Input
              id="outlet-year"
              type="number"
              min={1970}
              max={9999}
              defaultValue={y}
              key={y}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 1970 && n <= 9999 && n !== y)
                  onChange({ period: "custom", month: m, year: n });
              }}
            />
          </Field>
        </>
      )}
    </FieldGroup>
  );
}
