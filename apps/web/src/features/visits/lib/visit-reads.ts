import type {
  ReadPage,
  Reference,
  VisitDetail,
  VisitListItem,
} from "@sales-visit/contracts";
import { VISIT_PAGE_SIZE } from "@sales-visit/contracts";

import {
  api,
  currentAccount,
  accountCacheKey,
  SessionChangedError,
} from "@/features/auth/session";

import type { VisitFilters } from "./filter-visits";

export function visitFilterQuery(filters: VisitFilters) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({
    q: filters.q.trim(),
    channel: filters.channel,
    salesForceId: filters.member,
    outletId: filters.outlet,
    stock: filters.stock,
    date: filters.date,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    reportingWeek: filters.reportingWeek,
    reportingMonth: filters.reportingMonth,
    reportingYear: filters.reportingYear,
  }))
    if (value) query.set(key, value);
  return query;
}
export async function loadVisits(
  filters: VisitFilters,
  signal = new AbortController().signal
) {
  const scope = accountCacheKey();
  const check = () => {
    signal.throwIfAborted();
    if (scope !== accountCacheKey())
      throw new SessionChangedError("Akun berubah; kunjungan lama diabaikan.");
  };
  check();
  let offset =
    Math.floor(Number(filters.offset || 0) / VISIT_PAGE_SIZE) * VISIT_PAGE_SIZE;
  const query = visitFilterQuery(filters);
  query.set("view", "page");
  query.set("limit", String(VISIT_PAGE_SIZE));
  query.set("offset", String(offset));
  query.set("sort", filters.sort);
  query.set("direction", filters.direction);
  const [page, members, outlets] = await Promise.all([
    api<ReadPage<VisitListItem>>(`/visits?${query}`, { signal }),
    currentAccount()?.role === "sales_force"
      ? Promise.resolve({
          items: [
            {
              id: currentAccount()!.salesForceId!,
              name: currentAccount()!.name,
            },
          ],
          total: 1,
        })
      : api<ReadPage<Reference>>("/sales-force?view=page&limit=100", {
          signal,
        }),
    api<ReadPage<Reference>>("/outlets?view=page&limit=100", { signal }),
  ]);
  check();
  let result = page,
    attempts = 0;
  while (offset > 0 && offset >= result.total) {
    offset = result.total
      ? Math.floor((result.total - 1) / VISIT_PAGE_SIZE) * VISIT_PAGE_SIZE
      : 0;
    if (!result.total) break;
    if (attempts++ >= 2) throw new Error("Data kunjungan berubah. Coba lagi.");
    query.set("offset", String(offset));
    result = await api<ReadPage<VisitListItem>>(`/visits?${query}`, { signal });
    check();
  }
  return { ...result, members, outlets, offset, scope };
}
export const loadVisit = (id: string) =>
  api<VisitDetail>(
    `/visits/${encodeURIComponent(id)}?include=references&stockPage=first`
  );
