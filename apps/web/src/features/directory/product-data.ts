import {
  productManagementQuerySchema,
  type ProductManagementPage,
} from "@sales-visit/contracts";

import {
  accountCacheKey,
  api,
  SessionChangedError,
} from "@/features/auth/session";
export function productSearch(input: Record<string, unknown>) {
  const f = productManagementQuerySchema.shape;
  return {
    status: f.status.safeParse(input.status).data ?? "all",
    sort: f.sort.safeParse(input.sort).data ?? "name",
    direction: f.direction.safeParse(input.direction).data ?? "asc",
    page: f.page.safeParse(input.page).data ?? 1,
  };
}
export async function loadManagedProducts(
  filters: ReturnType<typeof productSearch> & { q: string },
  signal?: AbortSignal
) {
  const scope = accountCacheKey();
  const products = await api<ProductManagementPage>(
    `/admin/products?${new URLSearchParams({ ...filters, page: String(filters.page) })}`,
    { signal }
  );
  signal?.throwIfAborted();
  if (scope !== accountCacheKey())
    throw new SessionChangedError("Akun berubah; produk lama diabaikan.");
  return { products, scope };
}
