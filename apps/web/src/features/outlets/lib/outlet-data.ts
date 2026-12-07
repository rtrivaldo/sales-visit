import {
  isAdministrator,
  outletDirectoryQuerySchema,
  outletDashboardQuerySchema,
  type OutletDirectoryQuery,
  type OutletDashboardQuery,
  type OutletDirectoryPage,
  type OutletDashboard,
  type ReadPage,
  type Reference,
  type VisitListItem,
  type OutletDetail,
} from "@sales-visit/contracts";

import {
  api,
  ApiError,
  currentAccount,
  accountCacheKey,
  SessionChangedError,
} from "@/features/auth/session";
import {
  validateVisitSearch,
  type VisitFilters,
} from "@/features/visits/lib/filter-visits";
import { visitFilterQuery } from "@/features/visits/lib/visit-reads";

export type ManagedOutlet = OutletDetail & { references: string[] };
export const validOffset = (value: unknown) =>
  /^\d{1,6}$/.test(String(value)) && Number(value) <= 100000
    ? Number(value)
    : 0;
export function catalogQuery(q: string, offset: number) {
  const query = new URLSearchParams({
    view: "page",
    limit: "25",
    offset: String(offset),
  });
  if (q.trim()) query.set("q", q.trim());
  return query;
}
export function directorySearch(
  input: Record<string, unknown>
): OutletDirectoryQuery {
  const value = { ...input };
  if (!value.page && value.offset !== undefined)
    value.page = Math.floor(validOffset(value.offset) / 25) + 1;
  for (const key of ["salesForceId", "month", "year"])
    if (value[key] === "") delete value[key];
  return (
    outletDirectoryQuerySchema.safeParse(value).data ??
    outletDirectoryQuerySchema.parse({})
  );
}
export type OutletDetailSearch = OutletDashboardQuery & {
  directory: string;
  vPage: number;
  vFrom: string;
  vTo: string;
  vMonth: string;
  vYear: string;
  vMember: string;
  vChannel: string;
  vStock: string;
  vSort: VisitFilters["sort"];
  vDirection: VisitFilters["direction"];
};
export function detailSearch(
  input: Record<string, unknown>
): OutletDetailSearch {
  const clean = { ...input };
  if (!clean.reportPage && input.reportOffset !== undefined)
    clean.reportPage = Math.floor(validOffset(input.reportOffset) / 25) + 1;
  if (!clean.tab && validOffset(input.visitOffset) > 0) clean.tab = "visits";
  else if (!clean.tab && validOffset(input.reportOffset) > 0)
    clean.tab = "stock";
  const visitPage = Number(
    input.vPage ?? Math.floor(validOffset(input.visitOffset) / 25) + 1
  );
  for (const k of ["reportFrom", "reportTo", "reportMember", "month", "year"])
    if (clean[k] === "") delete clean[k];
  const dashboard =
    outletDashboardQuerySchema.safeParse(clean).data ??
    outletDashboardQuerySchema.parse({});
  const visits = validateVisitSearch({
    sort: input.vSort,
    direction: input.vDirection,
    dateFrom: input.vFrom,
    dateTo: input.vTo,
    reportingMonth: input.vMonth,
    reportingYear: input.vYear,
    member: input.vMember,
    channel: input.vChannel,
    stock: input.vStock,
  });
  return {
    ...dashboard,
    directory:
      typeof input.directory === "string" && input.directory.length <= 4096
        ? input.directory
        : "",
    vPage:
      Number.isInteger(visitPage) && visitPage > 0 && visitPage <= 4001
        ? visitPage
        : 1,
    vFrom: visits.dateFrom,
    vTo: visits.dateTo,
    vMonth: visits.reportingMonth,
    vYear: visits.reportingYear,
    vMember: visits.member,
    vChannel: visits.channel,
    vStock: visits.stock,
    vSort: visits.sort,
    vDirection: visits.direction,
  };
}
export function directoryReturn(value: string) {
  try {
    return directorySearch(JSON.parse(value));
  } catch {
    return directorySearch({});
  }
}
function queryValues(value: object) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(value))
    if (v !== undefined && v !== "") q.set(k, String(v));
  return q;
}
function readScope(signal: AbortSignal) {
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
const members = (signal: AbortSignal) =>
  currentAccount()?.role === "sales_force"
    ? Promise.resolve({ items: [], total: 0 } as ReadPage<Reference>)
    : api<ReadPage<Reference>>("/sales-force?view=page&limit=100", { signal });
export async function loadOutletDirectory(
  filters: OutletDirectoryQuery,
  signal = new AbortController().signal
) {
  const { scope, check } = readScope(signal),
    query = queryValues(outletDirectoryQuerySchema.parse(filters));

  query.set("view", "directory");
  const [page, options] = await Promise.all([
    api<OutletDirectoryPage>(`/outlets?${query}`, { signal }),
    members(signal),
  ]);
  check();
  return { ...page, members: options, scope };
}
function visitFilters(outletId: string, s: OutletDetailSearch) {
  return validateVisitSearch({
    outlet: outletId,
    sort: s.vSort,
    direction: s.vDirection,
    offset: String((s.vPage - 1) * 25),
    dateFrom: s.vFrom,
    dateTo: s.vTo,
    reportingMonth: s.vMonth,
    reportingYear: s.vYear,
    member: s.vMember,
    channel: s.vChannel,
    stock: s.vStock,
  });
}
export async function loadOutletDetail(
  outletId: string,
  search: OutletDetailSearch,
  signal = new AbortController().signal
) {
  const { scope, check } = readScope(signal);
  const params = queryValues(outletDashboardQuerySchema.parse(search));
  params.set("view", "monitoring");
  const managedRead = isAdministrator(currentAccount()?.role)
    ? api<ManagedOutlet>(
        `/admin/outlets/detail?${new URLSearchParams({ id: outletId })}`,
        { signal }
      ).catch((error) => {
        if (error instanceof ApiError && error.status === 403) return null;
        throw error;
      })
    : Promise.resolve(null);
  const visitsRead = async () => {
    if (search.tab !== "visits") return null;
    const filters = visitFilters(outletId, search),
      query = visitFilterQuery(filters);
    let offset = (search.vPage - 1) * 25;
    query.set("view", "page");
    query.set("limit", "25");
    query.set("sort", filters.sort);
    query.set("direction", filters.direction);
    for (let attempt = 0; attempt < 3; attempt++) {
      query.set("offset", String(offset));
      const data = await api<ReadPage<VisitListItem>>(`/visits?${query}`, {
        signal,
      });
      check();
      if (!data.total) return { ...data, items: [], page: 1 };
      if (offset < data.total)
        return { ...data, page: Math.floor(offset / 25) + 1 };
      offset = Math.floor((data.total - 1) / 25) * 25;
    }
    throw new Error("Data kunjungan berubah. Coba lagi.");
  };
  const [dashboard, managed, visits, options] = await Promise.all([
    api<OutletDashboard>(`/outlets/${encodeURIComponent(outletId)}?${params}`, {
      signal,
    }),
    managedRead,
    visitsRead(),
    ["visits", "stock"].includes(search.tab)
      ? members(signal)
      : Promise.resolve({ items: [], total: 0 } as ReadPage<Reference>),
  ]);
  check();
  return {
    dashboard,
    outlet: dashboard.outlet,
    managed,
    visits,
    members: options,
    scope,
  };
}
