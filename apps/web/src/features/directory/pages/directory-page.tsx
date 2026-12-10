import { isAdministrator } from "@sales-visit/contracts";
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";

import { DebouncedSearchInput } from "@/components/debounced-search-input";
import { ReadPagination } from "@/components/read-pagination";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAccount, accountCacheKey } from "@/features/auth/session";

import { ProductManagementPage } from "./product-management-page";

export function DirectoryPage() {
  const account = useAccount();
  const data = useLoaderData({ from: "/dashboard/directory" });
  const search = useSearch({ from: "/dashboard/directory" });
  const navigate = useNavigate({ from: "/directory" });
  // The router redirects this legacy value before loading/rendering. There is
  // deliberately no standalone stock-list fallback in the reference directory.
  if (search.kind === "stock-reports") return null;
  if (data.scope !== accountCacheKey())
    return <p role="status">Memuat referensi…</p>;
  if (search.kind === "products" && isAdministrator(account?.role))
    return <ProductManagementPage key={accountCacheKey()} />;
  const page = data.references ?? { items: [], total: 0 };
  const title = search.kind === "sales-force" ? "Sales Force" : "Produk";
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          {title}
        </h1>
        <p className="text-muted-foreground text-sm">
          Data referensi sesuai akses Anda.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>Nama dan ID dari master data.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Field>
            <FieldLabel htmlFor="directory-search">
              Cari nama atau ID
            </FieldLabel>
            <DebouncedSearchInput
              key={search.kind}
              id="directory-search"
              value={search.q}
              maxLength={200}
              onValueChange={(q) =>
                void navigate({
                  search: { ...search, q, offset: 0 },
                  replace: true,
                  resetScroll: false,
                })
              }
            />
          </Field>
          {!page.items.length && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Belum ada data yang sesuai</EmptyTitle>
                <EmptyDescription>
                  {search.q
                    ? "Ubah pencarian untuk melihat data lainnya."
                    : search.kind === "sales-force" &&
                        isAdministrator(account?.role)
                      ? "Tambahkan master melalui Kelola Sales Force."
                      : "Data referensi yang tersedia akan tampil di sini."}
                </EmptyDescription>
              </EmptyHeader>
              {search.kind === "sales-force" &&
                isAdministrator(account?.role) &&
                !search.q && (
                  <Button
                    nativeButton={false}
                    variant="outline"
                    render={
                      <Link
                        to="/master/sales-force"
                        search={{ q: "", after: "" }}
                      />
                    }
                  >
                    Kelola Sales Force
                  </Button>
                )}
            </Empty>
          )}
          {!!page.items.length && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  <TableHead>ID</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="whitespace-normal">
                      {record.name}
                    </TableCell>
                    <TableCell className="break-all whitespace-normal">
                      {record.id}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <ReadPagination
            offset={search.offset}
            count={page.items.length}
            total={page.total}
            onChange={(offset) =>
              void navigate({
                search: { ...search, offset },
                resetScroll: false,
              })
            }
          />
        </CardContent>
      </Card>
    </>
  );
}
