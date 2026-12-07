import { isAdministrator } from "@sales-visit/contracts";
import type {
  NamedStockReport,
  OutletReadDetail,
  OutletDetail,
  ReadPage,
  Reference,
  VisitListItem,
} from "@sales-visit/contracts";

import {
  api,
  ApiError,
  currentAccount,
  accountCacheKey,
  SessionChangedError,
} from "@/features/auth/session";

function outletReadScope(signal: AbortSignal) {
  const scope = accountCacheKey();
  const check = () => {
    signal.throwIfAborted();
    if (scope !== accountCacheKey())
      throw new SessionChangedError(
        "Akun berubah; data outlet lama diabaikan."
      );
  };
  check();
  return { scope, check };
}

export type ManagedOutlet = OutletDetail & { references: string[] };

export function catalogQuery(q: string, offset: number) {
  const query = new URLSearchParams({
    view: "page",
    limit: "25",
    offset: String(offset),
  });
  if (q.trim()) query.set("q", q.trim());
  return query;
}
export async function loadOutletDirectory(
  q: string,
  offset: number,
  signal = new AbortController().signal
) {
  const { scope, check } = outletReadScope(signal);
  const query = catalogQuery(q, offset);
  if (currentAccount()?.role === "sales_force") query.set("assigned", "own");
  const page = await api<ReadPage<Reference>>(`/outlets?${query}`, { signal });
  check();
  return { ...page, scope };
}
export async function loadOutletDetail(
  outletId: string,
  visitOffset: number,
  reportOffset: number,
  signal = new AbortController().signal
) {
  const { scope, check } = outletReadScope(signal);
  let managed: ManagedOutlet | null = null;
  if (isAdministrator(currentAccount()?.role)) {
    try {
      managed = await api<ManagedOutlet>(
        `/admin/outlets/detail?${new URLSearchParams({ id: outletId })}`,
        { signal }
      );
    } catch (error) {
      // A demoted Admin can still monitor via the operational read endpoint.
      if (!(error instanceof ApiError && error.status === 403)) throw error;
    }
  }
  check();
  const outlet: OutletReadDetail =
    managed ??
    (await api<OutletReadDetail>(`/outlets/${encodeURIComponent(outletId)}`, {
      signal,
    }));
  check();
  const query = new URLSearchParams({ view: "page", limit: "25", outletId });
  const [visits, stockReports] = await Promise.all([
    api<ReadPage<VisitListItem>>(`/visits?${query}&offset=${visitOffset}`, {
      signal,
    }),
    api<ReadPage<NamedStockReport>>(
      `/stock-reports?${query}&offset=${reportOffset}`,
      { signal }
    ),
  ]);
  check();
  return { outlet, managed, visits, stockReports, scope };
}
export const validOffset = (value: unknown) =>
  /^\d{1,6}$/.test(String(value)) && Number(value) <= 100000
    ? Number(value)
    : 0;
