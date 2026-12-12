import {
  isAdministrator,
  type ReadPage,
  type Reference,
  type ProductManagementPage,
} from "@sales-visit/contracts";

import {
  api,
  currentAccount,
  accountCacheKey,
  SessionChangedError,
} from "@/features/auth/session";
import { catalogQuery } from "@/features/outlets/lib/outlet-data";

import { loadManagedProducts, productSearch } from "./product-data";

export type DirectoryKind = "sales-force" | "products" | "stock-reports";
export async function loadDirectory(
  kind: DirectoryKind,
  q: string,
  offset: number,
  filters?: ReturnType<typeof productSearch>,
  signal?: AbortSignal
): Promise<{
  kind: DirectoryKind;
  scope: string;
  references?: ReadPage<Reference>;
  products?: ProductManagementPage;
}> {
  // Compatibility routes redirect before this loader; never issue a global
  // stock-list request if a stale caller still supplies the retired kind.
  if (kind === "sales-force")
    throw new Error("Gunakan Kelola Sales Force sesuai izin administrasi.");
  if (kind === "stock-reports")
    throw new Error(
      "Halaman laporan stok telah dipindahkan ke riwayat outlet."
    );
  if (kind === "products" && isAdministrator(currentAccount()?.role))
    return {
      kind,
      ...(await loadManagedProducts(
        { ...productSearch(filters ?? {}), q },
        signal
      )),
    };
  const scope = accountCacheKey(),
    query = catalogQuery(q, offset);
  const references = await api<ReadPage<Reference>>(`/${kind}?${query}`, {
    signal,
  });
  signal?.throwIfAborted();
  if (scope !== accountCacheKey())
    throw new SessionChangedError("Akun berubah; referensi lama diabaikan.");
  return { kind, scope, references };
}
