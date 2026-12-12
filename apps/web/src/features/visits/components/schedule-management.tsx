import { Menu } from "@base-ui/react/menu";
import { DotsThreeIcon } from "@phosphor-icons/react";
import {
  scheduleBatchSchema,
  type AssignmentMember,
  type AssignmentOutlet,
  type SelectionPage,
  type SchedulePreview,
  type ManagementResult,
} from "@sales-visit/contracts";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, accountCacheKey } from "@/features/auth/session";
import { useDebouncedValue } from "@/hooks/use-debounce";
import { managementError as failure } from "@/lib/management-error";

import { scheduleDays, type ScheduleRow } from "../lib/schedule-data";
import { ManagementMemberPicker } from "./management-member-picker";
const expected = (row: ScheduleRow) => ({
  salesForceId: row.salesForceId,
  outletId: row.outletId,
  weekday: row.weekday,
  updatedAt: row.updatedAt,
});

export function ScheduleAssignment({
  row,
  onClose,
  onMessage,
  fixedMember,
  triggerLabel = "Atur Jadwal",
}: {
  fixedMember?: AssignmentMember;
  triggerLabel?: string;
  row?: ScheduleRow;
  onClose?: () => void;
  onMessage: (text: string) => void;
}) {
  const [open, setOpen] = useState(!!row),
    [member, setMember] = useState<AssignmentMember | null>(
      row
        ? {
            id: row.salesForceId,
            name: row.salesForceName,
            supervisorName: null,
          }
        : (fixedMember ?? null)
    ),
    [days, setDays] = useState<number[]>(row ? [row.weekday] : []),
    [selected, setSelected] = useState<AssignmentOutlet[]>(
      row
        ? [
            {
              id: row.outletId,
              name: row.outletName,
              businessId: row.outletBusinessId,
              noRs: row.outletNoRs,
              weekdays: [row.weekday],
            },
          ]
        : []
    ),
    [query, setQuery] = useState(""),
    [after, setAfter] = useState(""),
    [page, setPage] = useState<SelectionPage<AssignmentOutlet>>({
      items: [],
      next: null,
    }),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<SchedulePreview | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [requestId, setRequestId] = useState(() => crypto.randomUUID()),
    [retry, setRetry] = useState(0);
  const router = useRouter(),
    scope = accountCacheKey(),
    q = useDebouncedValue(query.trim());
  useEffect(() => {
    if (!open || !member) return;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    if (query.trim() === q)
      void api<SelectionPage<AssignmentOutlet>>(
        `/schedule-management/outlets?${new URLSearchParams({ q, salesForceId: member.id, ...(after ? { after } : {}) })}`,
        { signal: controller.signal }
      )
        .then((value) => {
          if (active && scope === accountCacheKey()) setPage(value);
        })
        .catch(() => {
          if (active) setError("Pilihan outlet belum dapat dimuat. Coba lagi.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, member, q, query, after, scope, retry]);
  const change = () => {
    setPreview(null);
    setError("");
    setRequestId(crypto.randomUUID());
  };
  const choose = (outlet: AssignmentOutlet) => {
    change();
    setSelected((old) =>
      old.some((v) => v.id === outlet.id)
        ? old.filter((v) => v.id !== outlet.id)
        : row
          ? [outlet]
          : old.length >= 25
            ? (setError("Maksimal 25 outlet per pilihan."), old)
            : [...old, outlet]
    );
  };
  const payload = {
      requestId,
      salesForceId: member?.id ?? "",
      outletIds: selected.map((v) => v.id),
      weekdays: days,
    },
    valid = scheduleBatchSchema.safeParse(payload).success,
    move = !!row && member?.id !== row.salesForceId;
  const close = () => {
    if (!busy) {
      setOpen(false);
      onClose?.();
    }
  };
  const save = async () => {
    if (busy || !valid || scope !== accountCacheKey() || (move && !confirmed))
      return;
    setBusy(true);
    setError("");
    try {
      const result = await api<ManagementResult>(
        row
          ? `/schedule-management/${encodeURIComponent(row.id)}`
          : "/schedule-management/bulk",
        {
          method: row ? "PATCH" : "POST",
          body: JSON.stringify(
            row
              ? {
                  requestId,
                  expected: expected(row),
                  salesForceId: member!.id,
                  outletId: selected[0]!.id,
                  weekday: days[0],
                }
              : payload
          ),
        }
      );
      if (scope !== accountCacheKey()) return;
      onMessage(
        row
          ? "Jadwal berhasil diperbarui."
          : `${result.changed.toLocaleString("id-ID")} jadwal dibuat; ${result.existing.toLocaleString("id-ID")} kombinasi sudah ada.`
      );
      setOpen(false);
      onClose?.();
      setSelected([]);
      setDays([]);
      setPreview(null);
      setRequestId(crypto.randomUUID());
      await router.invalidate();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };
  const inspect = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const value = await api<SchedulePreview>("/schedule-management/preview", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (scope === accountCacheKey()) setPreview(value);
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          setOpen(v);
          if (!v) onClose?.();
        }
      }}
    >
      {!row && (
        <DialogTrigger render={<Button />}>{triggerLabel}</DialogTrigger>
      )}
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-3xl"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>
            {row ? "Edit Jadwal" : "Atur Jadwal Kunjungan"}
          </DialogTitle>
          <DialogDescription>
            Pilih outlet master untuk jadwal berulang. Ini tidak memberikan
            akses ke riwayat outlet yang belum dikunjungi.
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
          {fixedMember ? (
            <p className="text-sm">
              <span className="font-medium">{fixedMember.name}</span> ·{" "}
              {fixedMember.id}
            </p>
          ) : (
            <ManagementMemberPicker
              value={member}
              onChange={(value) => {
                change();
                setMember(value);
                setAfter("");
                setConfirmed(false);
              }}
            />
          )}
          <Field>
            <FieldLabel>Hari kunjungan</FieldLabel>
            <div className="flex flex-wrap gap-3">
              {scheduleDays.map((label, i) => (
                <label key={label} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={days.includes(i + 1)}
                    onCheckedChange={(checked) => {
                      change();
                      setDays((old) =>
                        row
                          ? checked
                            ? [i + 1]
                            : []
                          : checked
                            ? [...old, i + 1]
                            : old.filter((d) => d !== i + 1)
                      );
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="assign-outlet-search">
              Cari outlet master
            </FieldLabel>
            <Input
              id="assign-outlet-search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAfter("");
              }}
              maxLength={200}
              placeholder="Cari nama outlet, ID Outlet, atau No. RS..."
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {selected.map((outlet) => (
              <Button
                key={outlet.id}
                variant="outline"
                size="sm"
                onClick={() => choose(outlet)}
                aria-label={`Hapus pilihan ${outlet.name}`}
              >
                {outlet.name} ×
              </Button>
            ))}
            {!!selected.length && (
              <Button
                variant="ghost"
                onClick={() => {
                  change();
                  setSelected([]);
                }}
              >
                Hapus semua pilihan
              </Button>
            )}
          </div>
          {!row && (
            <Button
              variant="outline"
              className="w-fit"
              disabled={
                !member ||
                loading ||
                new Set([...selected, ...page.items].map((v) => v.id)).size > 25
              }
              onClick={() => {
                change();
                setSelected([
                  ...new Map(
                    [...selected, ...page.items].map((v) => [v.id, v])
                  ).values(),
                ]);
              }}
            >
              Pilih semua hasil di halaman ini ({page.items.length})
            </Button>
          )}
          <div
            className="max-h-64 overflow-y-auto rounded-lg border p-3"
            aria-label="Pilihan outlet untuk penjadwalan"
          >
            {!member ? (
              <p className="text-muted-foreground text-sm">
                Pilih Sales Force terlebih dahulu.
              </p>
            ) : loading ? (
              <p role="status">Memuat outlet…</p>
            ) : page.items.length ? (
              page.items.map((outlet) => (
                <label
                  key={outlet.id}
                  className="flex items-start gap-3 border-b py-3 last:border-0"
                >
                  <Checkbox
                    checked={selected.some((v) => v.id === outlet.id)}
                    onCheckedChange={() => choose(outlet)}
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium break-words">
                      {outlet.name}
                    </span>
                    <span className="text-muted-foreground block break-all">
                      ID Outlet: {outlet.businessId ?? "—"} · No. RS:{" "}
                      {outlet.noRs ?? "—"}
                    </span>
                    {!!outlet.weekdays.length && (
                      <span className="text-muted-foreground block text-xs">
                        Sudah terjadwal:{" "}
                        {outlet.weekdays
                          .map((d) => scheduleDays[d - 1])
                          .join(", ")}
                      </span>
                    )}
                  </span>
                </label>
              ))
            ) : (
              <p className="text-muted-foreground text-sm">
                Tidak ada outlet yang cocok.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {after && (
              <Button variant="outline" onClick={() => setAfter("")}>
                Kembali ke halaman pertama
              </Button>
            )}
            {page.next && (
              <Button variant="outline" onClick={() => setAfter(page.next!)}>
                Halaman outlet berikutnya
              </Button>
            )}
          </div>
          <p className="text-sm tabular-nums">
            {selected.length} outlet × {days.length} hari ={" "}
            {selected.length * days.length} kombinasi. Maksimal 100 kombinasi /
            25 outlet per transaksi.
          </p>
          {preview && (
            <p role="status" className="text-sm">
              {preview.created} jadwal baru · {preview.existing} kombinasi sudah
              ada. Data divalidasi kembali saat penyimpanan.
            </p>
          )}
          {move && (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={confirmed}
                onCheckedChange={(v) => setConfirmed(v === true)}
              />
              Saya mengonfirmasi pemindahan jadwal ke Sales Force {member?.name}
              .
            </label>
          )}
        </fieldset>
        {error && (
          <div role="alert">
            <p className="text-destructive text-sm">{error}</p>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setRetry((v) => v + 1)}
            >
              Muat ulang pilihan
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            Batal
          </Button>
          {!row && (
            <Button
              variant="outline"
              disabled={busy || !valid}
              onClick={() => void inspect()}
            >
              Pratinjau penugasan
            </Button>
          )}
          <Button
            disabled={
              busy || !valid || (!row && !preview) || (move && !confirmed)
            }
            onClick={() => void save()}
          >
            {busy ? "Menyimpan…" : "Simpan Jadwal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function ScheduleDelete({
  row,
  onClose,
  onMessage,
}: {
  row: ScheduleRow;
  onClose: () => void;
  onMessage: (text: string) => void;
}) {
  const router = useRouter(),
    scope = accountCacheKey(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requestId] = useState(() => crypto.randomUUID());
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent role="alertdialog" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Hapus Jadwal?</DialogTitle>
          <DialogDescription>
            {row.salesForceName} · {row.outletName} ·{" "}
            {scheduleDays[row.weekday - 1]}. Menghapus jadwal tidak menghapus
            kunjungan atau laporan stok historis.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              if (busy || scope !== accountCacheKey()) return;
              setBusy(true);
              void api(`/schedule-management/${encodeURIComponent(row.id)}`, {
                method: "DELETE",
                body: JSON.stringify({ requestId, expected: expected(row) }),
              })
                .then(async () => {
                  if (scope !== accountCacheKey()) return;
                  onMessage("Jadwal berhasil dihapus. Riwayat tetap disimpan.");
                  onClose();
                  await router.invalidate();
                })
                .catch((e) => setError(failure(e)))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Menghapus…" : "Hapus Jadwal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function ScheduleRowActions({
  row,
  onMessage,
}: {
  row: ScheduleRow;
  onMessage: (text: string) => void;
}) {
  const [action, setAction] = useState<"edit" | "delete" | null>(null);
  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Kelola jadwal ${row.salesForceName}, ${row.outletName}, ${scheduleDays[row.weekday - 1]}`}
            />
          }
        >
          <DotsThreeIcon />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end">
            <Menu.Popup className="bg-popover text-popover-foreground min-w-40 rounded-lg border p-1 shadow-md">
              <Menu.Item
                className="focus:bg-accent cursor-pointer rounded-md px-3 py-2 text-sm outline-none"
                onClick={() => setAction("edit")}
              >
                Edit Jadwal
              </Menu.Item>
              <Menu.Item
                className="text-destructive focus:bg-accent cursor-pointer rounded-md px-3 py-2 text-sm outline-none"
                onClick={() => setAction("delete")}
              >
                Hapus Jadwal
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {action === "edit" && (
        <ScheduleAssignment
          row={row}
          onClose={() => setAction(null)}
          onMessage={onMessage}
        />
      )}
      {action === "delete" && (
        <ScheduleDelete
          row={row}
          onClose={() => setAction(null)}
          onMessage={onMessage}
        />
      )}
    </>
  );
}
