import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useSearch,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";

import {
  ResponsiveTable,
  NumberedPagination,
} from "@/components/data-table-controls";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useAccount, accountCacheKey } from "@/features/auth/session";
import { ScheduleAssignment } from "@/features/visits/components/schedule-management";
import { scheduleDays } from "@/features/visits/lib/schedule-data";

import { MasterDelete } from "./delete-dialog";
import { MasterEditor } from "./editor";
import { MasterOutcome } from "./mutation";
import { OutletAssignmentEditor } from "./outlet-assignment-editor";
import { AccountAssociation } from "./page";
import { SupervisorControl } from "./supervisor-control";
export function SalesForceDetailPage() {
  const account = useAccount(),
    data = useLoaderData({ from: "/dashboard/master/sales-force/detail" }),
    search = useSearch({ from: "/dashboard/master/sales-force/detail" }),
    navigate = useNavigate({ from: "/master/sales-force/detail" }),
    loading = useRouterState({ select: (s) => s.isLoading }),
    requested = useRouterState({ select: (s) => s.location.search }),
    [notice, setNotice] = useState({ scope: "", text: "" });
  if (!isAdministrator(account?.role))
    return <p role="alert">Halaman ini hanya untuk Owner dan Admin.</p>;
  if (data.scope !== accountCacheKey())
    return (
      <Skeleton
        className="h-64 w-full"
        aria-label="Memuat detail Sales Force"
      />
    );
  const row = data.member,
    readOnly = !!account?.demo && !account.demo.writable,
    member = { id: row.id, name: row.name, supervisorName: row.supervisorName },
    message = (text: string) => setNotice({ scope: accountCacheKey(), text });
  const update = (patch: Partial<typeof search>) =>
    void navigate({
      search: (previous) => ({ ...previous, ...patch }),
      resetScroll: false,
    });
  return (
    <section className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-col items-start gap-2">
        <Button
          variant="ghost"
          nativeButton={false}
          render={
            <Link to="/master/sales-force" search={{ q: "", after: "" }} />
          }
        >
          Kembali ke Kelola Sales Force
        </Button>
        <h1
          id="master-title"
          tabIndex={-1}
          className="max-w-full text-2xl font-semibold break-words"
        >
          {row.name}
        </h1>
        <p className="text-muted-foreground text-sm break-all">
          Kode Sales Force: {row.id}
        </p>
      </header>
      {readOnly && (
        <p className="text-muted-foreground text-sm">
          Demo hanya-baca. Data tidak dapat diubah.
        </p>
      )}
      {notice.scope === accountCacheKey() && notice.text && (
        <p role="status">{notice.text}</p>
      )}
      <MasterOutcome onMessage={message} />
      <Tabs
        value={search.tab}
        onValueChange={(tab) => update({ tab: tab as typeof search.tab })}
        className="min-w-0"
      >
        <TabsList aria-label="Detail Sales Force" className="max-w-full">
          <TabsTrigger value="info">Informasi</TabsTrigger>
          <TabsTrigger value="outlets">Penugasan Outlet</TabsTrigger>
          <TabsTrigger value="settings">Pengaturan</TabsTrigger>
        </TabsList>
        <TabsContent value="info">
          <Card>
            <CardHeader>
              <CardTitle>Informasi Sales Force</CardTitle>
              <CardDescription>
                Data master dan penugasan saat ini.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <dl className="grid min-w-0 gap-5 break-words sm:grid-cols-2 [&>div]:min-w-0">
                <div>
                  <dt className="text-muted-foreground text-sm">Nama</dt>
                  <dd className="break-words">{row.name}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-sm">
                    Kode (tetap)
                  </dt>
                  <dd className="break-all">{row.id}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-sm">
                    Asosiasi akun
                  </dt>
                  <dd>
                    <AccountAssociation status={row.accountStatus} />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-sm">Supervisor</dt>
                  <dd>
                    {row.supervisorUserId
                      ? (row.supervisorName ?? "Penugasan tidak tersedia")
                      : "Belum ditugaskan"}
                    {row.supervisorUserId &&
                      (row.supervisorStatus !== "active" ||
                        row.supervisorRole !== "supervisor") && (
                        <Badge variant="outline">
                          Akses pemantauan tidak aktif
                        </Badge>
                      )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-sm">
                    Dibuat (WIB)
                  </dt>
                  <dd>
                    {new Date(row.createdAt).toLocaleString("id-ID", {
                      timeZone: "Asia/Jakarta",
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-sm">
                    Penugasan saat ini
                  </dt>
                  <dd>
                    {row.outletCount} outlet · {row.scheduleCount} jadwal per
                    pekan
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2">
                {!readOnly && (
                  <SupervisorControl
                    key={row.id + ":" + row.supervisorUserId}
                    row={row}
                    onMessage={message}
                  />
                )}
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<Link to="/supervisor-assignments" />}
                >
                  Buka Penugasan Supervisor
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="outlets" className="min-w-0">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2
                  id="member-outlets-title"
                  tabIndex={-1}
                  className="text-lg font-semibold"
                >
                  Outlet terjadwal
                </h2>
                <p className="text-muted-foreground text-sm">
                  Penugasan berdasarkan jadwal berulang, bukan kepemilikan
                  eksklusif outlet.
                </p>
              </div>
              {!readOnly && (
                <ScheduleAssignment
                  key={row.id + ":" + accountCacheKey()}
                  fixedMember={member}
                  triggerLabel="Tugaskan Outlet"
                  onMessage={message}
                />
              )}
            </div>
            <Field>
              <FieldLabel htmlFor="member-outlet-search">
                Cari outlet, ID bisnis, atau No. RS
              </FieldLabel>
              <DebouncedSearchInput
                id="member-outlet-search"
                maxLength={200}
                value={typeof requested.q === "string" ? requested.q : search.q}
                onValueChange={(q) => update({ q, page: 1 })}
              />
            </Field>
            {loading || !data.outlets ? (
              <Skeleton
                className="h-48 w-full"
                aria-label="Memuat penugasan outlet"
              />
            ) : (
              <>
                <ResponsiveTable>
                  <Table
                    aria-label="Penugasan outlet Sales Force; geser horizontal untuk kolom lainnya"
                    tabIndex={0}
                  >
                    <TableHeader>
                      <TableRow>
                        {[
                          "Outlet",
                          "ID bisnis",
                          "No. RS",
                          "Hari kunjungan",
                          "Jadwal per pekan",
                          ...(!readOnly ? ["Tindakan"] : []),
                        ].map((label) => (
                          <TableHead key={label}>{label}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.outlets.items.map((outlet) => (
                        <TableRow key={outlet.id}>
                          <TableCell className="max-w-64 font-medium break-words whitespace-normal">
                            {outlet.name}
                          </TableCell>
                          <TableCell>{outlet.businessId ?? "—"}</TableCell>
                          <TableCell>{outlet.noRs ?? "—"}</TableCell>
                          <TableCell>
                            <div className="flex max-w-64 flex-wrap gap-1">
                              {outlet.schedules.map((s) => (
                                <Badge key={s.id} variant="secondary">
                                  {scheduleDays[s.weekday - 1]}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="tabular-nums">
                            {outlet.schedules.length}
                          </TableCell>
                          {!readOnly && (
                            <TableCell>
                              <div className="flex flex-wrap gap-2">
                                {(["edit", "transfer", "remove"] as const).map(
                                  (mode) => (
                                    <OutletAssignmentEditor
                                      key={
                                        mode + JSON.stringify(outlet.schedules)
                                      }
                                      outlet={outlet}
                                      member={member}
                                      mode={mode}
                                      onMessage={message}
                                    />
                                  )
                                )}
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                      {!data.outlets.items.length && (
                        <TableRow>
                          <TableCell colSpan={readOnly ? 5 : 6}>
                            <Empty>
                              <EmptyHeader>
                                <EmptyTitle>
                                  {search.q
                                    ? "Tidak ada outlet yang cocok"
                                    : "Belum ada outlet terjadwal"}
                                </EmptyTitle>
                                <EmptyDescription>
                                  {search.q
                                    ? "Ubah pencarian untuk melihat penugasan lain."
                                    : "Tugaskan outlet dan pilih hari kunjungan untuk memulai."}
                                </EmptyDescription>
                              </EmptyHeader>
                            </Empty>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </ResponsiveTable>
                <NumberedPagination
                  page={data.outlets.page}
                  pageSize={25}
                  total={data.outlets.total}
                  count={data.outlets.items.length}
                  recordLabel="outlet"
                  navigationLabel="Halaman penugasan outlet"
                  onPage={(page) => update({ page })}
                />
              </>
            )}
          </div>
        </TabsContent>
        <TabsContent value="settings">
          <Card>
            <CardHeader>
              <CardTitle>Pengaturan Sales Force</CardTitle>
              <CardDescription>
                Kode tidak dapat diubah. Penghapusan memerlukan pemeriksaan
                seluruh referensi.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-4">
              {readOnly ? (
                <p>Pengaturan hanya dapat ditinjau.</p>
              ) : (
                <>
                  <MasterEditor row={row} onMessage={message} />
                  <MasterDelete
                    row={row}
                    onMessage={message}
                    onDeleted={() =>
                      void navigate({
                        to: "/master/sales-force",
                        search: { q: "", after: "" },
                        replace: true,
                      })
                    }
                  />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </section>
  );
}
