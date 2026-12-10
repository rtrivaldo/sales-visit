import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { XIcon } from "@phosphor-icons/react";
import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useSearch,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";

import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { accountCacheKey, useAccount } from "@/features/auth/session";
import { formatBusinessDate } from "@/lib/formatters";

import { EntrySelect } from "../components/entry-select";
import {
  ScheduleAssignment,
  ScheduleRowActions,
} from "../components/schedule-management";
import { ScheduleMonitoring } from "../components/schedule-monitoring";
import {
  ScheduleTable,
  SchedulePagination,
} from "../components/schedule-table";
import { WeeklyWorkload } from "../components/weekly-workload";
import {
  personalProgress,
  scheduleSearch,
  scheduleDays,
  type ScheduleSearch,
} from "../lib/schedule-data";

export function SchedulesPending() {
  const own = useAccount()?.role === "sales_force";
  return (
    <section
      aria-busy="true"
      aria-label="Memuat jadwal kunjungan"
      className="flex flex-col gap-5"
    >
      <p role="status">Memuat jadwal kunjungan…</p>
      <Skeleton className="h-10 w-2/3" />
      <div
        className={
          own
            ? "grid gap-3 sm:grid-cols-3"
            : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        }
      >
        {Array.from({ length: own ? 3 : 5 }, (_, index) => index).map((n) => (
          <Skeleton key={n} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-2 w-full" />
      <Skeleton className="h-64 w-full" />
    </section>
  );
}
export function SchedulesPage() {
  const page = useLoaderData({ from: "/dashboard/schedules" });
  const search = useSearch({ from: "/dashboard/schedules" });
  const navigate = useNavigate({ from: "/schedules" });
  const loading = useRouterState({ select: (state) => state.isLoading });
  // Committed match search lags behind the URL during slow loaders. Echo the
  // requested URL to debounced controls so newer drafts are not mistaken for
  // back navigation and cleared while an older query is still in flight.
  const requestedLocation = useRouterState({
    select: (state) => state.location.search,
  });
  const requestedSearch = scheduleSearch(requestedLocation);
  const account = useAccount(),
    own = account?.role === "sales_force";
  const [searchRevision, setSearchRevision] = useState(0);
  const [notice, setNotice] = useState({ scope: "", text: "" });
  const onMessage = (text: string) =>
    setNotice({ scope: accountCacheKey(), text });
  // A role/realm change may precede the replacement router loader. Never
  // paint previously authorized cached rows under the new account scope.
  if (page.scope !== accountCacheKey()) return <SchedulesPending />;
  const readOnly = !!account?.demo && !account.demo.writable;
  const matrix = !own && search.mode === "workload";
  const canManage =
    !own &&
    !!account &&
    ["owner", "admin", "supervisor"].includes(account.role ?? "") &&
    !readOnly;
  const selectedDay =
    search.weekday === "today" ? page.weekday : Number(search.weekday);
  const weekly = search.weekday === "all";
  const update = (patch: Partial<ScheduleSearch>, replace = false) =>
    void navigate({
      search: (previous) => ({ ...previous, ...patch, page: 1 }),
      replace,
      resetScroll: false,
    });
  const progress = personalProgress(page, search.weekday);
  const metrics = [
    {
      label: weekly ? "Target outlet–hari" : "Outlet terjadwal",
      value: progress.total,
    },
    { label: "Sudah dikunjungi", value: progress.completed },
    { label: "Belum dikunjungi", value: progress.pending },
  ];
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold">
            {own ? "Agenda kunjungan Anda" : "Monitoring jadwal kunjungan"}
          </h1>
          <p className="text-muted-foreground text-sm">
            {formatBusinessDate(page.today)} WIB · Jadwal berulang setiap pekan.
          </p>
          <p className="text-muted-foreground max-w-2xl text-sm">
            {own
              ? "Pilih hari, cek target outlet, lalu buat laporan kunjungan."
              : account?.role === "supervisor"
                ? "Pantau jadwal Sales Force dalam tim yang ditugaskan kepada Anda."
                : "Pantau distribusi jadwal dan cakupan outlet Sales Force sesuai akses Anda."}{" "}
            Status berdasarkan laporan pada tanggal jadwal di minggu berjalan
            (Senin–Minggu), bukan riwayat sepanjang waktu.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <ScheduleAssignment key={accountCacheKey()} onMessage={onMessage} />
          )}
          {!own && isAdministrator(account?.role) && !readOnly && (
            <Button
              variant="outline"
              nativeButton={false}
              render={
                <Link to="/master/sales-force" search={{ q: "", after: "" }} />
              }
            >
              Kelola Sales Force
            </Button>
          )}
        </div>
      </header>
      {notice.scope === accountCacheKey() && notice.text && (
        <p role="status" className="text-sm">
          {notice.text}
        </p>
      )}
      {readOnly && (
        <p className="text-muted-foreground text-sm">
          Demo hanya-baca. Data dapat ditinjau; laporan tidak dapat disimpan.
        </p>
      )}
      {own ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {metrics.map((metric) => (
            <Card key={metric.label}>
              <CardHeader>
                <CardDescription>{metric.label}</CardDescription>
                <CardTitle className="text-3xl tabular-nums">
                  {metric.value.toLocaleString("id-ID")}
                </CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      ) : (
        <ScheduleMonitoring summary={page.summary} />
      )}
      {own ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span>
              Progres{" "}
              {weekly ? "pekan ini (target outlet–hari)" : "hari terpilih"} ·
              sesuai pencarian
            </span>
            <span className="tabular-nums">
              {progress.completed}/{progress.total} · {progress.percent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Progres kunjungan sesuai hari dan pencarian"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            aria-valuetext={`${progress.completed} dari ${progress.total} target dikunjungi`}
            className="bg-muted h-2 overflow-hidden rounded-full"
          >
            <div
              className="bg-primary h-full"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Satu outlet dihitung sekali per hari terjadwal. Filter status hanya
            menyaring daftar; progres tetap membandingkan seluruh target pada
            hari dan pencarian terpilih.
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          Ringkasan seluruh jadwal kunjungan sesuai cakupan akses Anda, terlepas
          dari filter tabel. Atur jadwal melalui Web sesuai akses Anda; alur
          Telegram tetap tersedia.
        </p>
      )}
      {own && (
        <div
          role="group"
          aria-label="Pilih hari jadwal"
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8"
        >
          {scheduleDays.map((day, index) => (
            <Button
              key={day}
              variant={selectedDay === index + 1 ? "default" : "outline"}
              aria-pressed={selectedDay === index + 1}
              className="h-auto min-h-11 flex-col gap-1 py-2"
              onClick={() =>
                update({
                  weekday:
                    index + 1 === page.weekday
                      ? "today"
                      : (String(index + 1) as ScheduleSearch["weekday"]),
                })
              }
            >
              <span>
                {day}
                {index + 1 === page.weekday ? " · Hari ini" : ""}
              </span>
            </Button>
          ))}
          <Button
            variant={weekly ? "default" : "outline"}
            aria-pressed={weekly}
            className="min-h-11"
            onClick={() => update({ weekday: "all" })}
          >
            Semua hari
          </Button>
        </div>
      )}
      {!own && (
        <ToggleGroup
          value={[search.mode ?? "list"]}
          onValueChange={(values) => {
            const mode = values[0];
            if (mode && mode !== (search.mode ?? "list"))
              update({ mode: mode as ScheduleSearch["mode"], q: "" });
          }}
          aria-label="Mode pemantauan jadwal"
          className="flex flex-wrap gap-2"
        >
          <Toggle
            value="list"
            render={<Button variant={matrix ? "outline" : "default"} />}
          >
            Daftar Jadwal
          </Toggle>
          <Toggle
            value="workload"
            render={<Button variant={matrix ? "default" : "outline"} />}
          >
            Distribusi Beban Mingguan
          </Toggle>
        </ToggleGroup>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor="schedule-search">
            {own
              ? "Cari nama atau ID outlet"
              : matrix
                ? "Cari nama atau ID Sales Force"
                : "Cari nama atau ID Sales Force dan outlet"}
          </FieldLabel>
          <InputGroup>
            <DebouncedSearchInput
              key={searchRevision}
              grouped
              id="schedule-search"
              maxLength={200}
              value={requestedSearch.q}
              placeholder={
                own
                  ? "Cari nama atau ID outlet..."
                  : matrix
                    ? "Cari nama atau ID Sales Force..."
                    : "Cari nama atau ID Sales Force dan outlet..."
              }
              onValueChange={(q) => update({ q }, true)}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => {
                  setSearchRevision((value) => value + 1);
                  if (requestedSearch.q || requestedSearch.page !== 1)
                    update({ q: "" }, true);
                }}
              >
                <XIcon aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
        {own ? (
          <EntrySelect
            id="schedule-status"
            required={false}
            label="Status kunjungan"
            value={search.status}
            options={[
              { value: "all", label: "Semua status" },
              { value: "pending", label: "Belum dikunjungi" },
              { value: "completed", label: "Sudah dikunjungi" },
            ]}
            onChange={(status) =>
              update({ status: status as ScheduleSearch["status"] })
            }
          />
        ) : !matrix ? (
          <>
            <EntrySelect
              id="schedule-day"
              required={false}
              label="Hari jadwal"
              value={search.weekday}
              options={[
                { value: "today", label: "Hari ini" },
                { value: "all", label: "Semua hari" },
                ...scheduleDays.map((label, i) => ({
                  value: String(i + 1),
                  label,
                })),
              ]}
              onChange={(weekday) =>
                update({ weekday: weekday as ScheduleSearch["weekday"] })
              }
            />
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {own
            ? weekly
              ? "Agenda pekan ini"
              : `Agenda ${scheduleDays[selectedDay - 1]}`
            : matrix
              ? "Distribusi Beban Mingguan"
              : "Daftar jadwal"}
        </h2>
        <Button
          variant="ghost"
          onClick={() => {
            setSearchRevision((value) => value + 1);
            update({
              weekday: "today",
              q: "",
              salesForceId: "",
              status: "all",
            });
          }}
        >
          Reset filter
        </Button>
      </div>

      {matrix && page.workload ? (
        <WeeklyWorkload
          data={page.workload}
          onPage={(number) =>
            void navigate({
              search: (previous) => ({ ...previous, page: number }),
              resetScroll: false,
            })
          }
          onCell={(salesForceId, day) =>
            update({
              mode: "list",
              salesForceId,
              weekday: String(day) as ScheduleSearch["weekday"],
              q: "",
              status: "all",
            })
          }
        />
      ) : (
        <>
          <ScheduleTable
            managementActions={
              canManage
                ? (row) => (
                    <ScheduleRowActions row={row} onMessage={onMessage} />
                  )
                : undefined
            }
            rows={page.items}
            own={own}
            sort={search.sort}
            direction={search.direction}
            loading={loading}
            onSort={(sort) =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  sort,
                  direction:
                    previous.sort === sort && previous.direction === "asc"
                      ? "desc"
                      : "asc",
                  page: 1,
                }),
                resetScroll: false,
              })
            }
          />
          <SchedulePagination
            data={page}
            onPage={(number) =>
              void navigate({
                search: (previous) => ({ ...previous, page: number }),
                resetScroll: false,
              })
            }
          />
        </>
      )}
    </section>
  );
}
