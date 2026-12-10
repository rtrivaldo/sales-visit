import { productNameSchema, type ManagedProduct } from "@sales-visit/contracts";
import {
  useLoaderData,
  useSearch,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";

import {
  ResponsiveTable,
  SortableTableHead,
  NumberedPagination,
} from "@/components/data-table-controls";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Field, FieldLabel, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { api, accountCacheKey, useAccount } from "@/features/auth/session";
import { EntrySelect } from "@/features/visits/components/entry-select";
import { formatTime } from "@/lib/formatters";
import { managementError } from "@/lib/management-error";

import { productSearch } from "../product-data";

type Edit =
  | { kind: "create" }
  | { kind: "edit" | "status"; row: ManagedProduct };
function ProductEditor({
  action,
  onClose,
  onSaved,
}: {
  action: Edit;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const [name, setName] = useState(
      action.kind === "create" ? "" : action.row.name
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requestId, setRequestId] = useState(() => crypto.randomUUID()),
    scope = accountCacheKey();
  const status = action.kind === "status",
    activate = status && !action.row.active,
    title = status
      ? activate
        ? "Aktifkan Produk?"
        : "Nonaktifkan Produk?"
      : action.kind === "create"
        ? "Tambah Produk"
        : "Edit Produk",
    valid = status || productNameSchema.safeParse(name).success;
  const save = async () => {
    if (busy || !valid || scope !== accountCacheKey()) return;
    setBusy(true);
    setError("");
    try {
      await api(
        action.kind === "create"
          ? "/admin/products"
          : `/admin/products/${encodeURIComponent(action.row.id)}${status ? "/status" : ""}`,
        {
          method: action.kind === "create" ? "POST" : "PATCH",
          body: JSON.stringify(
            action.kind === "create"
              ? { requestId, name }
              : status
                ? {
                    requestId,
                    active: activate,
                    expectedRevision: action.row.revision,
                  }
                : { requestId, name, expectedRevision: action.row.revision }
          ),
        }
      );
      if (scope !== accountCacheKey()) return;
      window.dispatchEvent(new Event("product-catalog-changed"));
      onSaved(
        status
          ? activate
            ? "Produk diaktifkan."
            : "Produk dinonaktifkan. Laporan historis tetap tersedia."
          : "Produk berhasil disimpan."
      );
      onClose();
    } catch (e) {
      setError(managementError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {status
              ? `${action.row.name}. ${activate ? "Produk kembali tersedia untuk laporan baru." : "Produk tidak dapat dipakai pada laporan baru di Web maupun Telegram. Riwayat laporan dan kuantitas tidak dihapus."}`
              : "Nama akan diperbarui pada katalog. ID internal tetap; perubahan tidak menghapus laporan historis."}
          </DialogDescription>
        </DialogHeader>
        {!status && (
          <Field data-invalid={!valid && !!name}>
            <FieldLabel htmlFor="product-name" required>
              Nama Produk
            </FieldLabel>
            <Input
              id="product-name"
              autoFocus
              value={name}
              maxLength={256}
              disabled={busy}
              onChange={(e) => {
                setName(e.target.value);
                setRequestId(crypto.randomUUID());
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void save();
                }
              }}
            />
            {!valid && !!name && (
              <FieldError>
                Nama wajib diisi, maksimal 256 karakter yang dapat dicetak.
              </FieldError>
            )}
          </Field>
        )}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button
            variant={status && !activate ? "destructive" : "default"}
            disabled={busy || !valid}
            onClick={() => void save()}
          >
            {busy
              ? "Menyimpan…"
              : status
                ? activate
                  ? "Aktifkan Produk"
                  : "Nonaktifkan Produk"
                : "Simpan Produk"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function ProductManagementPage() {
  const data = useLoaderData({ from: "/dashboard/directory" }),
    search = useSearch({ from: "/dashboard/directory" }),
    navigate = useNavigate({ from: "/directory" }),
    router = useRouter(),
    account = useAccount(),
    loading = useRouterState({ select: (s) => s.isLoading }),
    requested = useRouterState({ select: (s) => s.location.search }),
    [action, setAction] = useState<Edit | null>(null),
    [notice, setNotice] = useState({ scope: "", text: "" });
  if (data.scope !== accountCacheKey() || !data.products)
    return <p role="status">Memuat produk…</p>;
  const page = data.products,
    readOnly = !!account?.demo && !account.demo.writable,
    update = (patch: Partial<typeof search>) =>
      void navigate({
        search: (previous) => ({ ...previous, ...patch, page: 1 }),
        resetScroll: false,
      }),
    requestedFilters = productSearch(requested);
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Daftar Produk</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Kelola katalog untuk laporan stok. Menonaktifkan produk tidak
            menghapus riwayat.
          </p>
        </div>
        {!readOnly && (
          <Button onClick={() => setAction({ kind: "create" })}>
            Tambah Produk
          </Button>
        )}
      </header>
      {readOnly && (
        <p className="text-muted-foreground text-sm">
          Demo hanya-baca. Produk tidak dapat diubah.
        </p>
      )}
      {notice.scope === accountCacheKey() && notice.text && (
        <p role="status" className="text-sm">
          {notice.text}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="product-search">Cari Produk</FieldLabel>
          <DebouncedSearchInput
            id="product-search"
            value={typeof requested.q === "string" ? requested.q : search.q}
            maxLength={200}
            onValueChange={(q) => update({ q })}
            placeholder="Cari nama produk..."
          />
        </Field>
        <EntrySelect
          id="product-status"
          label="Status Produk"
          required={false}
          value={requestedFilters.status}
          options={[
            { value: "all", label: "Semua status" },
            { value: "active", label: "Aktif" },
            { value: "inactive", label: "Nonaktif" },
          ]}
          onChange={(status) =>
            update({ status: status as typeof search.status })
          }
        />
      </div>
      <ResponsiveTable>
        <Table
          aria-label="Daftar Produk; geser horizontal untuk kolom lainnya"
          aria-busy={loading}
          tabIndex={0}
        >
          <TableHeader>
            <TableRow>
              {(
                [
                  ["name", "Nama Produk"],
                  ["active", "Status"],
                  ["updatedAt", "Terakhir diubah"],
                ] as const
              ).map(([key, label]) => (
                <SortableTableHead
                  key={key}
                  label={label}
                  active={search.sort === key}
                  direction={search.direction}
                  onSort={() =>
                    update({
                      sort: key,
                      direction:
                        search.sort === key && search.direction === "asc"
                          ? "desc"
                          : "asc",
                    })
                  }
                />
              ))}
              {!readOnly && <TableHead>Kelola</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!loading &&
              page.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-80 font-medium break-words whitespace-normal">
                    {row.name}
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.active ? "secondary" : "outline"}>
                      {row.active ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {row.updatedAt ? formatTime(row.updatedAt) : "—"}
                  </TableCell>
                  {!readOnly && (
                    <TableCell>
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit Produk ${row.name}`}
                          onClick={() => setAction({ kind: "edit", row })}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAction({ kind: "status", row })}
                        >
                          {row.active ? "Nonaktifkan" : "Aktifkan"}
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            {(loading || !page.items.length) && (
              <TableRow>
                <TableCell
                  colSpan={readOnly ? 3 : 4}
                  className="whitespace-normal"
                >
                  {loading
                    ? "Memuat produk…"
                    : search.q || search.status !== "all"
                      ? "Tidak ada produk yang cocok. Ubah pencarian atau filter status."
                      : "Belum ada Produk. Tambahkan Produk pertama untuk mulai mengisi laporan stok."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </ResponsiveTable>
      <NumberedPagination
        page={page.page}
        pageSize={25}
        total={page.total}
        count={page.items.length}
        recordLabel="produk"
        navigationLabel="Halaman produk"
        onPage={(number) =>
          void navigate({
            search: (previous) => ({ ...previous, page: number }),
            resetScroll: false,
          })
        }
      />
      {action && !readOnly && (
        <ProductEditor
          key={accountCacheKey()}
          action={action}
          onClose={() => setAction(null)}
          onSaved={(text) => {
            setNotice({ scope: accountCacheKey(), text });
            void router.invalidate();
          }}
        />
      )}
    </section>
  );
}
