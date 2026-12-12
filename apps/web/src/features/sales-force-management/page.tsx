import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";

import {
  NumberedPagination,
  ResponsiveTable,
} from "@/components/data-table-controls";
import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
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
import { useAccount, accountCacheKey } from "@/features/auth/session";
import { EntrySelect } from "@/features/visits/components/entry-select";

import { accountStatusLabels } from "./data";
import { MasterEditor } from "./editor";
import { MasterOutcome } from "./mutation";
export function AccountAssociation({ status }: { status: string | null }) {
  return (
    <div className="flex flex-wrap gap-1">
      {status ? (
        [...new Set(status.split(", "))].map((value) => (
          <Badge
            key={value}
            variant={value === "active" ? "secondary" : "outline"}
          >
            {accountStatusLabels[value] ?? "Tertaut"}
          </Badge>
        ))
      ) : (
        <Badge variant="outline">Belum tertaut</Badge>
      )}
    </div>
  );
}
export function SalesForceManagementPage() {
  const account = useAccount(),
    data = useLoaderData({ from: "/dashboard/master/sales-force" }),
    search = useSearch({ from: "/dashboard/master/sales-force" }),
    navigate = useNavigate({ from: "/master/sales-force" }),
    loading = useRouterState({ select: (s) => s.isLoading }),
    requested = useRouterState({ select: (s) => s.location.search }),
    [notice, setNotice] = useState({ scope: "", text: "" });
  const message = (text: string) =>
    setNotice({ scope: accountCacheKey(), text });
  if (!isAdministrator(account?.role))
    return <p role="alert">Halaman ini hanya untuk Owner dan Admin.</p>;
  if (data.scope !== accountCacheKey())
    return <Skeleton className="h-64 w-full" aria-label="Memuat Sales Force" />;
  const readOnly = !!account?.demo && !account.demo.writable,
    update = (patch: Partial<typeof search>) =>
      void navigate({
        search: (old) => ({ ...old, ...patch, page: 1, after: "" }),
        replace: true,
        resetScroll: false,
      });
  const metrics = [
    ["Total Sales Force", data.summary.total],
    ["Sales Force dengan akun aktif", data.summary.activeAccounts],
    ["Sales Force tanpa Supervisor", data.summary.withoutSupervisor],
    [
      "Sales Force belum memiliki outlet terjadwal",
      data.summary.withoutOutlets,
    ],
  ] as const;
  return (
    <section
      className="flex min-w-0 flex-col gap-5"
      aria-labelledby="master-title"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            id="master-title"
            tabIndex={-1}
            className="text-2xl font-semibold"
          >
            Kelola Sales Force
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Kelola data Sales Force, hubungan Supervisor, serta penugasan outlet
            dalam satu tempat.
          </p>
        </div>
        {!readOnly && <MasterEditor onMessage={message} />}
      </header>
      {readOnly && (
        <p className="text-muted-foreground text-sm">
          Demo hanya-baca. Data dapat ditinjau, tetapi tidak dapat diubah.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([label, value]) => (
          <Card key={label}>
            <CardHeader>
              <CardDescription>{label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">
                {value.toLocaleString("id-ID")}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      {notice.scope === accountCacheKey() && notice.text && (
        <p role="status">{notice.text}</p>
      )}
      <MasterOutcome onMessage={message} />
      <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field>
          <FieldLabel htmlFor="master-search">
            Cari nama atau kode Sales Force
          </FieldLabel>
          <DebouncedSearchInput
            id="master-search"
            value={typeof requested.q === "string" ? requested.q : search.q}
            maxLength={200}
            placeholder="Cari Sales Force..."
            onValueChange={(q) => update({ q })}
          />
        </Field>
        <EntrySelect
          id="master-account"
          required={false}
          label="Status akun"
          value={search.account}
          options={[
            { value: "all", label: "Semua akun" },
            { value: "unlinked", label: "Belum tertaut" },
            ...Object.entries(accountStatusLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
          onChange={(status) =>
            update({ account: status as typeof search.account })
          }
        />
        <EntrySelect
          id="master-supervisor"
          required={false}
          label="Penugasan Supervisor"
          value={search.supervisor}
          options={[
            { value: "all", label: "Semua Supervisor" },
            { value: "assigned", label: "Sudah ditugaskan" },
            { value: "unassigned", label: "Tanpa Supervisor" },
          ]}
          onChange={(supervisor) =>
            update({ supervisor: supervisor as typeof search.supervisor })
          }
        />
        <EntrySelect
          id="master-outlet"
          required={false}
          label="Penugasan outlet"
          value={search.outlet}
          options={[
            { value: "all", label: "Semua outlet" },
            { value: "assigned", label: "Memiliki outlet terjadwal" },
            { value: "unassigned", label: "Belum memiliki outlet" },
          ]}
          onChange={(outlet) =>
            update({ outlet: outlet as typeof search.outlet })
          }
        />
      </div>
      <div className="flex justify-between gap-2">
        <h2 className="text-lg font-semibold">Data Sales Force</h2>
        <Button
          variant="ghost"
          onClick={() =>
            update({ q: "", account: "all", supervisor: "all", outlet: "all" })
          }
        >
          Reset filter
        </Button>
      </div>
      <ResponsiveTable>
        <Table
          aria-label="Kelola Sales Force; geser horizontal untuk kolom lainnya"
          tabIndex={0}
          aria-busy={loading}
        >
          <TableHeader>
            <TableRow>
              {[
                "Sales Force",
                "Akun",
                "Supervisor",
                "Outlet",
                "Jadwal",
                "Tindakan",
              ].map((label) => (
                <TableHead key={label}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!loading &&
              data.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Link
                      to="/master/sales-force/detail"
                      search={{ id: row.id, tab: "info", q: "", page: 1 }}
                      className="block max-w-64 truncate font-medium underline underline-offset-4"
                    >
                      {row.name}
                    </Link>
                    <span
                      className="text-muted-foreground block max-w-64 truncate text-xs"
                      title={row.id}
                    >
                      {row.id}
                    </span>
                  </TableCell>
                  <TableCell>
                    <AccountAssociation status={row.accountStatus} />
                  </TableCell>
                  <TableCell>
                    <span className="block max-w-52 truncate">
                      {row.supervisorUserId
                        ? (row.supervisorName ?? "Supervisor tidak tersedia")
                        : "Belum ditugaskan"}
                    </span>
                    {row.supervisorUserId &&
                      (row.supervisorStatus !== "active" ||
                        row.supervisorRole !== "supervisor") && (
                        <Badge variant="outline">
                          Akses pemantauan tidak aktif
                        </Badge>
                      )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row.outletCount}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {row.scheduleCount}
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="outline"
                      size="sm"
                      nativeButton={false}
                      render={
                        <Link
                          to="/master/sales-force/detail"
                          search={{ id: row.id, tab: "info", q: "", page: 1 }}
                        />
                      }
                    >
                      Kelola
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            {loading && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Skeleton
                    className="h-32 w-full"
                    aria-label="Memuat data Sales Force"
                  />
                </TableCell>
              </TableRow>
            )}
            {!loading && !data.items.length && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Belum ada Sales Force yang sesuai</EmptyTitle>
                      <EmptyDescription>
                        Tambahkan Sales Force baru atau ubah pencarian dan
                        filter.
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
        page={data.page}
        pageSize={25}
        total={data.total}
        count={data.items.length}
        recordLabel="Sales Force"
        navigationLabel="Halaman Sales Force"
        onPage={(page) =>
          void navigate({
            search: (old) => ({ ...old, page }),
            resetScroll: false,
          })
        }
      />
    </section>
  );
}
