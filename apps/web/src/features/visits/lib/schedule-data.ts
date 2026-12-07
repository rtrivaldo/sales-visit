import {
  scheduleTableQuerySchema,
  type ScheduleTablePage,
  type ScheduleTableQuery,
} from "@sales-visit/contracts";

import {
  accountCacheKey,
  api,
  SessionChangedError,
} from "@/features/auth/session";

export const scheduleDays = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];
export type ScheduleRow = ScheduleTablePage["items"][number];
export type ScheduleView = ScheduleTablePage & { scope: string };
export type ScheduleSearch = Omit<ScheduleTableQuery, "salesForceId"> & {
  salesForceId: string;
};

export function scheduleSearch(input: Record<string, unknown>): ScheduleSearch {
  const fields = scheduleTableQuerySchema.shape;
  return {
    q: fields.q.safeParse(input.q).data ?? "",
    weekday: fields.weekday.safeParse(input.weekday).data ?? "today",
    salesForceId:
      fields.salesForceId.safeParse(input.salesForceId || undefined).data ?? "",
    status: fields.status.safeParse(input.status).data ?? "all",
    sort: fields.sort.safeParse(input.sort).data ?? "outletName",
    direction: fields.direction.safeParse(input.direction).data ?? "asc",
    page: fields.page.safeParse(input.page).data ?? 1,
  };
}

export async function loadSchedules(
  filters: ScheduleSearch,
  own: boolean,
  signal: AbortSignal
): Promise<ScheduleView> {
  const scope = accountCacheKey();
  const params = new URLSearchParams({
    view: "table",
    weekday: filters.weekday,
    q: filters.q,
    status: filters.status,
    sort: filters.sort,
    direction: filters.direction,
    page: String(filters.page),
  });
  if (!own && filters.salesForceId)
    params.set("salesForceId", filters.salesForceId);
  const data = await api<ScheduleTablePage>(`/schedules?${params}`, { signal });
  signal.throwIfAborted();
  if (scope !== accountCacheKey())
    throw new SessionChangedError("Akun berubah; jadwal lama diabaikan.");
  return { ...data, scope };
}

export function personalProgress(data: ScheduleTablePage, weekday: string) {
  const day = weekday === "today" ? data.weekday : Number(weekday);
  const days =
    weekday === "all"
      ? data.days
      : data.days.filter((item) => item.weekday === day);
  const total = days.reduce((sum, item) => sum + item.total, 0);
  const completed = days.reduce((sum, item) => sum + item.completed, 0);
  return {
    total,
    completed,
    pending: total - completed,
    percent: total ? Math.round((completed / total) * 100) : 0,
  };
}

export { pageNumbers } from "@/lib/page-numbers";
