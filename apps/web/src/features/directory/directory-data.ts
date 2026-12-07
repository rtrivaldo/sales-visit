import type { ReadPage, Reference } from "@sales-visit/contracts";

import { api } from "@/features/auth/session";
import { catalogQuery } from "@/features/outlets/lib/outlet-data";

export type DirectoryKind = "sales-force" | "products" | "stock-reports";
export async function loadDirectory(
  kind: DirectoryKind,
  q: string,
  offset: number
) {
  // Compatibility routes redirect before this loader; never issue a global
  // stock-list request if a stale caller still supplies the retired kind.
  if (kind === "stock-reports")
    throw new Error(
      "Halaman laporan stok telah dipindahkan ke riwayat outlet."
    );
  const query = catalogQuery(q, offset);
  return {
    kind,
    references: await api<ReadPage<Reference>>(`/${kind}?${query}`),
  };
}
