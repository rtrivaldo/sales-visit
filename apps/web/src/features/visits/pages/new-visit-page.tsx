import {
  createVisitSchema,
  parseQuantity,
  parseVisitAnswer,
  visitQuestions,
  type CreateVisit,
  type Visit,
  type VisitOutletOption,
} from "@sales-visit/contracts";
import { useSearch, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, useAccount, ApiError } from "@/features/auth/session";
import { VisitStockFields } from "@/features/stock-reports/components/visit-stock-fields";

import { EntrySelect } from "../components/entry-select";
import { RupiahInput } from "../components/rupiah-input";
import type { StockRow } from "../lib/visit-entry";
import { loadVisitOutletOptions } from "../lib/visit-outlet-options";
const sections = [
  "Saldo Digipos",
  "Perdana SA",
  "VF Data",
  "VF Voice",
  "Outlet Aktif",
  "Total Belanja",
];
export function NewVisitPage() {
  const navigate = useNavigate(),
    router = useRouter();
  const [visitDate, setVisitDate] = useState(() =>
    new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16)
  );
  const account = useAccount(),
    initial = useSearch({ from: "/dashboard/visits/new" }).outlet;
  const [options, setOptions] = useState<VisitOutletOption[]>([]),
    [outletId, setOutletId] = useState(initial ?? ""),
    [optionsLoading, setOptionsLoading] = useState(true),
    [optionsError, setOptionsError] = useState(""),
    [optionsRevision, setOptionsRevision] = useState(0);
  const selected = options.find((option) => option.id === outletId) ?? null;
  const selectionUnavailable =
    !optionsLoading && !optionsError && !!outletId && !selected;
  const [values, setValues] = useState<Record<string, string>>({}),
    [errors, setErrors] = useState<Record<string, string>>({}),
    [error, setError] = useState("");
  const [includeStock, setIncludeStock] = useState(false),
    [stockRows, setStockRows] = useState<StockRow[]>([]);
  const [allowed, setAllowed] = useState<boolean | null>(null),
    [pending, setPending] = useState(false);
  const sending = useRef(false),
    key = useRef(crypto.randomUUID()),
    frozen = useRef<CreateVisit | null>(null);
  useEffect(() => {
    let active = true;
    void api<{ allowed: boolean }>("/visits/entry-permission")
      .then((r) => {
        if (active) setAllowed(r.allowed);
      })
      .catch(() => {
        if (active)
          setError(
            "Izin pelaporan belum dapat diperiksa. Muat ulang untuk mencoba lagi."
          );
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    setOutletId(initial ?? "");
  }, [initial, account?.id]);
  useEffect(() => {
    let active = true;
    setOptionsLoading(true);
    setOptionsError("");
    void loadVisitOutletOptions(() => active)
      .then((items) => {
        if (active) setOptions(items);
      })
      .catch(() => {
        if (active) {
          setOptions([]);
          setOptionsError(
            "Daftar outlet belum dapat dimuat. Periksa koneksi lalu coba lagi."
          );
        }
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [account?.id, optionsRevision]);
  const update = (field: string, value: string) =>
    setValues((old) => ({ ...old, [field]: value }));
  const input = (question: (typeof visitQuestions)[number]) => {
    const [field, label, kind] = question;
    if (kind === "week" || kind === "boolean")
      return (
        <EntrySelect
          key={field}
          id={field}
          label={label}
          value={values[field] ?? ""}
          error={errors[field]}
          onChange={(value) => update(field, value)}
          options={
            kind === "week"
              ? [1, 2, 3, 4].map((week) => ({
                  value: String(week),
                  label: `Minggu ke-${week}`,
                }))
              : [
                  { value: "Y", label: "Ya" },
                  { value: "N", label: "Tidak" },
                ]
          }
        />
      );
    const props = {
      id: field,
      required: true,
      value: values[field] ?? "",
      "aria-invalid": !!errors[field],
      "aria-describedby": errors[field] ? `${field}-error` : undefined,
    };
    return (
      <Field key={field} data-invalid={!!errors[field]}>
        <FieldLabel htmlFor={field} required>
          {label}
        </FieldLabel>
        {kind === "currency" ? (
          <RupiahInput
            {...props}
            onValueChange={(value) => update(field, value)}
          />
        ) : (
          <Input
            {...props}
            inputMode="numeric"
            onChange={(e) => update(field, e.target.value)}
          />
        )}
        {errors[field] && (
          <FieldError id={`${field}-error`}>{errors[field]}</FieldError>
        )}
      </Field>
    );
  };
  function validate(): CreateVisit | undefined {
    const data: Record<string, unknown> = {
      outletId: selected?.id,
      visitedAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(visitDate)
        ? `${visitDate}:00+07:00`
        : "",
    };
    for (const [field] of visitQuestions)
      data[field] = parseVisitAnswer(field, values[field] ?? "");
    const nextErrors: Record<string, string> = {};
    if (includeStock) {
      data.stockReport = {
        reportedAt: new Date().toISOString(),
        items: stockRows.map((r) => ({
          productId: r.productId,
          quantity: parseQuantity(r.quantity),
        })),
      };
      if (!stockRows.length) nextErrors.rows = "Tambahkan minimal satu produk.";
      const seen = new Set<string>();
      for (const row of stockRows) {
        if (!row.productId || seen.has(row.productId))
          nextErrors[`${row.id}.product`] = "Pilih produk yang berbeda.";
        seen.add(row.productId);
        if (parseQuantity(row.quantity) === undefined)
          nextErrors[`${row.id}.quantity`] =
            "Isi bilangan bulat nol atau lebih.";
      }
    }
    const parsed = createVisitSchema.safeParse(data);
    if (!parsed.success)
      for (const issue of parsed.error.issues)
        nextErrors[String(issue.path[0])] =
          issue.path[0] === "outletId"
            ? "Pilih outlet yang dapat Anda akses."
            : issue.path[0] === "visitedAt"
              ? "Isi tanggal kunjungan yang valid."
              : String(issue.path[0]).startsWith("is")
                ? "Pilih Ya atau Tidak."
                : issue.path[0] === "reportingWeek"
                  ? "Pilih Minggu 1 sampai Minggu 4."
                  : "Isi bilangan bulat 0 sampai 9.007.199.254.740.991; pecahan dan nilai negatif tidak diperbolehkan.";
    setErrors(nextErrors);
    setError("");
    return !Object.keys(nextErrors).length && parsed.success
      ? parsed.data
      : undefined;
  }
  async function submit(data: CreateVisit) {
    if (sending.current) return;
    if (!allowed) {
      setError(
        "Pratinjau valid. Demo Mode hanya baca; tidak ada data disimpan."
      );
      return;
    }
    sending.current = true;
    frozen.current = data;
    setPending(true);
    setError("");
    try {
      const visit = await api<Visit>("/visits", {
        method: "POST",
        headers: { "Idempotency-Key": key.current },
        body: JSON.stringify(data),
      });
      // Clear all router loader data, including previously visited dashboards,
      // schedules, outlet details and history, only after confirmed persistence.
      await router.invalidate();
      await navigate({
        to: "/visits/$visitId",
        params: { visitId: visit.id },
        search: { submitted: true },
        replace: true,
      });
    } catch (cause) {
      if (cause instanceof ApiError && [400, 403, 404].includes(cause.status)) {
        frozen.current = null;
        key.current = crypto.randomUUID();
        if (cause.status === 404) setOptionsRevision((value) => value + 1);
        const inactive =
          cause.status === 400 &&
          typeof cause.details === "object" &&
          cause.details !== null &&
          "error" in cause.details &&
          typeof cause.details.error === "string" &&
          cause.details.error.startsWith("Produk telah dinonaktifkan.");
        if (inactive)
          window.dispatchEvent(new Event("product-catalog-changed"));
        setError(
          inactive
            ? "Produk telah dinonaktifkan. Pilih produk aktif pengganti; jumlah dan jawaban lain tetap tersimpan."
            : "Data atau izin tidak valid. Jawaban tetap tersimpan; periksa lalu coba lagi."
        );
      } else
        setError(
          "Hasil penyimpanan belum dapat dipastikan. Coba simpan lagi dengan data yang sama; duplikat dicegah."
        );
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  if (account?.role !== "sales_force")
    return <p>Pelaporan hanya tersedia untuk Sales Force.</p>;
  if (allowed === null)
    return <p role="status">{error || "Memeriksa izin pelaporan…"}</p>;
  return (
    <section className="flex max-w-3xl flex-col gap-5">
      <h1 className="text-2xl font-semibold">Buat Laporan Kunjungan</h1>
      {!allowed && (
        <p role="status">
          Demo Mode hanya baca. Anda dapat mencoba formulir tanpa menyimpan.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (optionsLoading || optionsError || !selected) {
            setErrors((old) => ({
              ...old,
              outletId: "Pilih outlet yang ditugaskan kepada Anda.",
            }));
            return;
          }
          const data = frozen.current ?? validate();
          if (data) void submit(data);
        }}
      >
        <FieldGroup>
          <fieldset
            disabled={pending || !!frozen.current}
            className="flex min-w-0 flex-col gap-6"
          >
            <FieldSet>
              <FieldLegend>Informasi Kunjungan</FieldLegend>
              <p className="text-muted-foreground text-sm">
                Sales Force: {account.name} · {account.salesForceId}
              </p>
              <EntrySelect
                id="outlet"
                label="Outlet"
                value={selected?.id ?? ""}
                disabled={optionsLoading || !!optionsError || !options.length}
                error={
                  selectionUnavailable
                    ? "Outlet yang dipilih tidak lagi ditugaskan kepada Anda. Pilih outlet lain."
                    : errors.outletId
                }
                onChange={(id) => {
                  setOutletId(options.some((o) => o.id === id) ? id : "");
                  setErrors((old) => ({ ...old, outletId: "" }));
                }}
                options={options.map((o) => ({
                  value: o.id,
                  label: `${o.businessId ?? o.id} — ${o.name}`,
                }))}
              />
              {optionsLoading && (
                <p role="status">Memuat outlet yang ditugaskan…</p>
              )}
              {!optionsLoading && !optionsError && !options.length && (
                <p role="status">
                  Belum ada outlet yang ditugaskan kepada Anda.
                </p>
              )}
              {optionsError && (
                <div>
                  <p role="alert">{optionsError}</p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setOptionsRevision((value) => value + 1)}
                  >
                    Coba lagi
                  </Button>
                </div>
              )}
              {input(visitQuestions[0])}
              <Field data-invalid={!!errors.visitedAt}>
                <FieldLabel htmlFor="visitedAt" required>
                  Tanggal Kunjungan
                </FieldLabel>
                <Input
                  id="visitedAt"
                  type="datetime-local"
                  required
                  value={visitDate}
                  aria-invalid={!!errors.visitedAt}
                  aria-describedby={
                    errors.visitedAt
                      ? "visitedAt-help visitedAt-error"
                      : "visitedAt-help"
                  }
                  onChange={(e) => setVisitDate(e.target.value)}
                />
                <FieldDescription id="visitedAt-help">
                  Tanggal dan waktu dalam WIB.
                </FieldDescription>
                {errors.visitedAt && (
                  <FieldError id="visitedAt-error">
                    {errors.visitedAt}
                  </FieldError>
                )}
              </Field>
            </FieldSet>
            {sections.map((section) => (
              <FieldSet key={section}>
                <FieldLegend>{section}</FieldLegend>
                <FieldGroup className="sm:flex-row">
                  {visitQuestions
                    .filter(([, label]) =>
                      label.toLowerCase().startsWith(section.toLowerCase())
                    )
                    .map(input)}
                </FieldGroup>
              </FieldSet>
            ))}
            <VisitStockFields
              enabled={includeStock}
              rows={stockRows}
              errors={errors}
              onToggle={() => setIncludeStock((value) => !value)}
              onChange={setStockRows}
            />
          </fieldset>
          <Button
            type="submit"
            disabled={pending || optionsLoading || !!optionsError || !selected}
          >
            {pending
              ? "Menyimpan…"
              : allowed
                ? "Simpan laporan kunjungan"
                : "Periksa formulir demo"}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}
