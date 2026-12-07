import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useState } from "react";

import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { OperationalPending } from "@/components/operational-state";
import { ReadPagination } from "@/components/read-pagination";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { accountCacheKey, useAccount } from "@/features/auth/session";

import { OutletEditor } from "../management/editor";
import { OutletOutcome } from "../management/mutation";

export function OutletsPage() {
  const account = useAccount();
  const [message, setMessage] = useState("");
  const data = useLoaderData({ from: "/dashboard/outlets" });
  const { q, offset } = useSearch({ from: "/dashboard/outlets" });
  const navigate = useNavigate({ from: "/outlets" });
  if (data.scope !== accountCacheKey()) return <OperationalPending />;
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1
          id="outlet-title"
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight md:text-3xl"
        >
          Outlet
        </h1>
        <p className="text-muted-foreground text-sm">
          {account?.role === "sales_force"
            ? "Outlet terjadwal atau pernah Anda laporkan, beserta riwayat milik Anda."
            : account?.role === "supervisor"
              ? "Daftar outlet yang pernah dikunjungi oleh Sales Force dalam pengawasan Anda."
              : "Master Outlet dan riwayat operasional sesuai akses Anda."}
        </p>
      </div>
      {isAdministrator(account?.role) && (
        <>
          <div className="flex flex-wrap gap-2">
            <OutletEditor onMessage={setMessage} />
          </div>
          <p role="status" aria-live="polite">
            {message}
          </p>
          <OutletOutcome onMessage={setMessage} />
        </>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            Daftar Outlet{" "}
            <Badge variant="secondary">
              {data.total.toLocaleString("id-ID")}
            </Badge>
          </CardTitle>
          <CardDescription>
            Nama dan ID bisnis Outlet. Buka detail untuk melihat No. RS dan
            riwayat sesuai akses.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Field>
            <FieldLabel htmlFor="outlet-search">
              Cari nama atau ID Outlet
            </FieldLabel>
            <DebouncedSearchInput
              id="outlet-search"
              value={q}
              maxLength={200}
              onValueChange={(value) =>
                void navigate({
                  search: { q: value, offset: 0 },
                  replace: true,
                  resetScroll: false,
                })
              }
            />
          </Field>
          {data.items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Outlet</TableHead>
                  <TableHead>ID</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((outlet) => (
                  <TableRow key={outlet.id}>
                    <TableCell>
                      <Link
                        to="/outlets/$outletId"
                        params={{ outletId: outlet.id }}
                        search={{}}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {outlet.name}
                      </Link>
                    </TableCell>
                    <TableCell className="break-all whitespace-normal">
                      {outlet.businessId ?? "Belum tersedia"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Tidak ada Outlet yang sesuai</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
          <ReadPagination
            offset={offset}
            count={data.items.length}
            total={data.total}
            onChange={(next) =>
              void navigate({ search: { q, offset: next }, resetScroll: false })
            }
          />
        </CardContent>
      </Card>
    </>
  );
}
