import {
  UsersIcon,
  StorefrontIcon,
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
} from "@phosphor-icons/react";
import type { ScheduleMonitoringSummary } from "@sales-visit/contracts";

import {
  Card,
  CardHeader,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";

export function ScheduleMonitoring({
  summary,
}: {
  summary?: ScheduleMonitoringSummary;
}) {
  // Older APIs do not supply management aggregates. Never invent totals from a
  // page or show zero as if the authorized dataset had been measured.
  if (!summary)
    return (
      <p role="status" className="text-muted-foreground text-sm">
        Ringkasan operasional belum tersedia. Muat ulang setelah layanan
        diperbarui.
      </p>
    );
  const metrics = [
    {
      label: "Jumlah Sales Force",
      value: summary.totalSalesForce,
      description: "Total Sales Force sesuai cakupan akses.",
      Icon: UsersIcon,
    },
    {
      label: "Jumlah Outlet",
      value: summary.totalOutlets,
      description: "Total outlet unik yang terjadwal.",
      Icon: StorefrontIcon,
    },
    {
      label: "Jumlah Jadwal",
      value: summary.totalSchedules,
      description: "Total jadwal kunjungan Senin–Minggu.",
      Icon: CalendarIcon,
    },
    {
      label: "Jadwal selesai pekan ini",
      value: summary.completedSchedules,
      description: "Jadwal yang telah dikunjungi.",
      Icon: CheckCircleIcon,
    },
    {
      label: "Jadwal belum selesai",
      value: summary.pendingSchedules,
      description: "Jadwal yang belum dikunjungi.",
      Icon: ClockIcon,
    },
  ];
  const percent = summary.totalSchedules
    ? Math.round((summary.completedSchedules / summary.totalSchedules) * 100)
    : 0;
  const number = (value: number) => value.toLocaleString("id-ID");
  return (
    <div
      className="flex min-w-0 flex-col gap-4"
      data-testid="schedule-monitoring"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {metrics.map(({ label, value, description, Icon }) => (
          <Card key={label} className="gap-0 py-4">
            <CardHeader className="gap-2 px-4">
              <CardDescription className="flex items-start justify-between gap-2">
                <span>{label}</span>
                <Icon className="size-5 shrink-0" aria-hidden="true" />
              </CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {number(value)}
              </CardTitle>
              <CardDescription className="text-xs">
                {description}
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <span>Progres jadwal pekan ini</span>
          <span className="tabular-nums">
            {number(summary.completedSchedules)}/
            {number(summary.totalSchedules)} · {number(percent)}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Progres jadwal pekan ini"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${number(summary.completedSchedules)} dari ${number(summary.totalSchedules)} jadwal selesai`}
          className="bg-muted h-2 overflow-hidden rounded-full"
        >
          <div className="bg-primary h-full" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-muted-foreground text-xs">
          Jadwal belum selesai termasuk hari mendatang, bukan berarti terlambat.
        </p>
      </div>
    </div>
  );
}
