import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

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
import { api, accountCacheKey } from "@/features/auth/session";
import { EntrySelect } from "@/features/visits/components/entry-select";
import { managementError } from "@/lib/management-error";

import type { ManagedSalesForce } from "./data";
export function SupervisorControl({
  row,
  onMessage,
}: {
  row: ManagedSalesForce;
  onMessage: (text: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [options, setOptions] = useState<{ id: string; name: string }[]>([]),
    [next, setNext] = useState<string | null>(""),
    [cursor, setCursor] = useState(""),
    [selected, setSelected] = useState(row.supervisorUserId ?? ""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [retry, setRetry] = useState(0),
    router = useRouter(),
    scope = accountCacheKey(),
    lock = useRef(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    void api<{ items: { id: string; name: string }[]; next: string | null }>(
      "/supervisors?" + new URLSearchParams({ after: cursor }),
      { signal: controller.signal }
    )
      .then((page) => {
        if (active && scope === accountCacheKey()) {
          setOptions((old) =>
            cursor
              ? [
                  ...new Map(
                    [...old, ...page.items].map((s) => [s.id, s])
                  ).values(),
                ]
              : page.items
          );
          setNext(page.next);
        }
      })
      .catch(() => {
        if (active) setError("Daftar Supervisor belum dapat dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, cursor, scope, retry]);
  const save = async () => {
    if (lock.current || scope !== accountCacheKey() || uncertain) return;
    lock.current = true;
    setBusy(true);
    try {
      await api("/supervisor-assignments", {
        method: "PUT",
        body: JSON.stringify({
          salesForceId: row.id,
          supervisorUserId: selected || null,
        }),
      });
      if (scope !== accountCacheKey()) return;
      setOpen(false);
      onMessage("Penugasan Supervisor berhasil disimpan.");
      await router.invalidate();
    } catch (e) {
      setUncertain(true);
      setError(
        managementError(e) +
          " Periksa penugasan terbaru sebelum mengirim perubahan lain."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          if (value) {
            setSelected(row.supervisorUserId ?? "");
            setConfirmed(false);
            setUncertain(false);
            setError("");
            setCursor("");
            setOptions([]);
          }
          setOpen(value);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>
        Atur Supervisor
      </DialogTrigger>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Penugasan Supervisor · {row.name}</DialogTitle>
          <DialogDescription>
            Akses pemantauan seluruh riwayat aktivitas tim berubah segera
            setelah disimpan. Supervisor yang terakhir disimpan menjadi
            penugasan saat ini.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          Saat ini: {row.supervisorName ?? "Belum ditugaskan"}
        </p>
        <fieldset disabled={busy || uncertain} className="flex flex-col gap-4">
          <EntrySelect
            id="member-supervisor"
            label="Supervisor baru"
            required={false}
            value={selected}
            options={[
              { value: "", label: "Tanpa Supervisor" },
              ...options.map((s) => ({ value: s.id, label: s.name })),
              ...(row.supervisorUserId &&
              !options.some((s) => s.id === row.supervisorUserId)
                ? [
                    {
                      value: row.supervisorUserId,
                      label:
                        row.supervisorName ??
                        "Penugasan saat ini (tidak tersedia)",
                    },
                  ]
                : []),
            ]}
            onChange={(value) => {
              setSelected(value);
              setConfirmed(false);
            }}
          />
          {loading && <p role="status">Memuat Supervisor…</p>}
          {next && !loading && (
            <Button
              variant="outline"
              disabled={busy || uncertain}
              onClick={() => setCursor(next)}
            >
              Muat Supervisor berikutnya
            </Button>
          )}
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              disabled={busy || uncertain}
              checked={confirmed}
              onCheckedChange={(value) => setConfirmed(value === true)}
            />
            Saya memahami perubahan akses pemantauan tim dan mengonfirmasi
            penugasan ini.
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {error && !uncertain && (
          <Button variant="outline" onClick={() => setRetry((v) => v + 1)}>
            Coba muat lagi
          </Button>
        )}
        {uncertain && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              void router.invalidate().then(() => setOpen(false));
            }}
          >
            Periksa penugasan terbaru
          </Button>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Batal
          </Button>
          <Button
            disabled={
              busy ||
              loading ||
              uncertain ||
              !confirmed ||
              selected === (row.supervisorUserId ?? "") ||
              (selected !== "" && !options.some((s) => s.id === selected))
            }
            onClick={() => void save()}
          >
            {busy ? "Menyimpan…" : "Simpan Supervisor"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
