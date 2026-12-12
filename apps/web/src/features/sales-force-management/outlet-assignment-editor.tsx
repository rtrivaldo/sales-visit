import type { AssignedOutlet, AssignmentMember } from "@sales-visit/contracts";
import { useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";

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
import { FieldSet, FieldLegend, FieldGroup } from "@/components/ui/field";
import { api, accountCacheKey } from "@/features/auth/session";
import { ManagementMemberPicker } from "@/features/visits/components/management-member-picker";
import { scheduleDays } from "@/features/visits/lib/schedule-data";
import { managementError } from "@/lib/management-error";
export function OutletAssignmentEditor({
  outlet,
  member,
  mode,
  onMessage,
}: {
  outlet: AssignedOutlet;
  member: AssignmentMember;
  mode: "edit" | "remove" | "transfer";
  onMessage: (text: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [days, setDays] = useState(outlet.schedules.map((s) => s.weekday)),
    [target, setTarget] = useState(member),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requestId, setRequestId] = useState(() => crypto.randomUUID()),
    lock = useRef(false),
    router = useRouter(),
    scope = accountCacheKey();
  const title =
    mode === "edit"
      ? "Ubah hari"
      : mode === "remove"
        ? "Lepas Outlet"
        : "Pindahkan Jadwal";
  const change = () => {
    setError("");
    setRequestId(crypto.randomUUID());
  };
  const save = async () => {
    if (lock.current || scope !== accountCacheKey()) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await api("/schedule-management/outlet", {
        method: "POST",
        body: JSON.stringify({
          requestId,
          salesForceId: member.id,
          outletId: outlet.id,
          targetSalesForceId: mode === "transfer" ? target.id : member.id,
          weekdays: mode === "remove" ? [] : days,
          expected: outlet.schedules,
        }),
      });
      if (scope !== accountCacheKey()) return;
      setOpen(false);
      onMessage(
        mode === "remove"
          ? "Penugasan outlet dilepas. Riwayat tetap disimpan."
          : "Penugasan outlet berhasil diperbarui."
      );
      await router.invalidate();
    } catch (e) {
      setError(managementError(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          if (value) {
            setDays(outlet.schedules.map((s) => s.weekday));
            setTarget(member);
            setConfirmed(false);
            setError("");
            setRequestId(crypto.randomUUID());
          }
          setOpen(value);
        }
      }}
    >
      <DialogTrigger
        aria-label={title + " " + outlet.name}
        render={
          <Button variant={mode === "remove" ? "ghost" : "outline"} size="sm" />
        }
      >
        {title}
      </DialogTrigger>
      <DialogContent
        role={mode === "remove" ? "alertdialog" : "dialog"}
        finalFocus={() => document.getElementById("member-outlets-title")}
        showCloseButton={!busy}
        className="max-h-[90svh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {title} · {outlet.name}
          </DialogTitle>
          <DialogDescription>
            {mode === "remove"
              ? "Semua hari terjadwal untuk outlet ini pada Sales Force terpilih akan dihapus. Master outlet, jadwal Sales Force lain, kunjungan dan laporan stok historis tetap disimpan."
              : mode === "transfer"
                ? "Seluruh penugasan outlet pada Sales Force asal dipindahkan sesuai hari terpilih. Konflik hari pada tujuan akan ditolak tanpa perubahan parsial; jadwal tujuan yang lain tetap disimpan."
                : "Pilih hari pengganti untuk outlet ini saja. Hari yang tidak dipilih dilepas; jadwal outlet lain dan riwayat tidak diubah."}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          {member.name} · {member.id}
          <br />
          Saat ini:{" "}
          {outlet.schedules.map((s) => scheduleDays[s.weekday - 1]).join(", ")}
        </p>
        <FieldGroup>
          <fieldset disabled={busy} className="flex flex-col gap-4">
            {mode === "transfer" && (
              <ManagementMemberPicker
                value={target}
                onChange={(value) => {
                  change();
                  setTarget(value);
                  setConfirmed(false);
                }}
              />
            )}
            {mode !== "remove" && (
              <FieldSet>
                <FieldLegend>Hari kunjungan</FieldLegend>
                <div className="flex flex-wrap gap-3">
                  {scheduleDays.map((label, i) => (
                    <label
                      key={label}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Checkbox
                        checked={days.includes(i + 1)}
                        onCheckedChange={(checked) => {
                          change();
                          setDays((old) =>
                            checked
                              ? [...old, i + 1]
                              : old.filter((d) => d !== i + 1)
                          );
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </FieldSet>
            )}
            {mode === "transfer" && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={confirmed}
                  onCheckedChange={(v) => setConfirmed(v === true)}
                />
                Saya mengonfirmasi pemindahan dari {member.name} ke{" "}
                {target.name}.
              </label>
            )}
          </fieldset>
        </FieldGroup>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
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
            variant={mode === "remove" ? "destructive" : "default"}
            disabled={
              busy ||
              (mode !== "remove" && !days.length) ||
              (mode === "transfer" && (!confirmed || target.id === member.id))
            }
            onClick={() => void save()}
          >
            {busy
              ? "Menyimpan…"
              : mode === "remove"
                ? "Ya, lepas penugasan"
                : "Simpan Penugasan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
