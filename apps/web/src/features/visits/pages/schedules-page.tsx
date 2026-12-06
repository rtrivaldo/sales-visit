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
  ScheduleTable,
  SchedulePagination,
} from "../components/schedule-table";
import {
  personalProgress,
  scheduleSearch,
  scheduleDays,
  type ScheduleSearch,
} from "../lib/schedule-data";

export function SchedulesPending() {
  return (
    <section
      aria-busy="true"
      aria-label="Memuat jadwal kunjungan"
      className="flex flex-col gap-5"
    >
      <p role="status">Memuat jadwal kunjungan…</p>
      <Skeleton className="h-10 w-2/3" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-28" />
        ))}
      </div>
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
  // A role/realm change may precede the replacement router loader. Never
  // paint previously authorized cached rows under the new account scope.
  if (page.scope !== accountCacheKey()) return <SchedulesPending />;
  const readOnly = !!account?.demo && !account.demo.writable;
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
  const metrics = own
    ? [
        {
          label: weekly ? "Target outlet–hari" : "Outlet terjadwal",
          value: progress.total,
        },
        { label: "Sudah dikunjungi", value: progress.completed },
        { label: "Belum dikunjungi", value: progress.pending },
      ]
    : [
        {
          label: "Sales Force di halaman ini",
          value: new Set(page.items.map((r) => r.salesForceId)).size,
        },
        { label: "Jadwal di halaman ini", value: page.items.length },
        {
          label: "Outlet unik di halaman ini",
          value: new Set(page.items.map((r) => r.outletId)).size,
        },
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
        {!own && isAdministrator(account?.role) && !readOnly && (
          <Button
            nativeButton={false}
            render={
              <Link to="/master/sales-force" search={{ q: "", after: "" }} />
            }
          >
            Kelola Sales Force
          </Button>
        )}
      </header>
      {readOnly && (
        <p className="text-muted-foreground text-sm">
          Demo hanya-baca. Data dapat ditinjau; laporan tidak dapat disimpan.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {metrics.map((metric) => (
          <Card key={metric.label}>
            <CardHeader>
              <CardDescription>{metric.label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">
                {metric.value}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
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
          Ringkasan halaman sesuai filter, bukan total seluruh jadwal.
          Pengelolaan jadwal melalui alur Telegram yang sudah tersedia.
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
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor="schedule-search">
            {own
              ? "Cari nama atau ID outlet"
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
        ) : (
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
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {own
            ? weekly
              ? "Agenda pekan ini"
              : `Agenda ${scheduleDays[selectedDay - 1]}`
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
      {loading ? (
        <div className="flex justify-center py-10">
          <p role="status" className="text-muted-foreground text-sm">
            Memuat jadwal…
          </p>
        </div>
      ) : (
        <>
          <ScheduleTable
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
