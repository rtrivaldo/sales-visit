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

export function pageNumbers(
  page: number,
  pages: number
): (number | "ellipsis")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const selected = new Set([
    1,
    pages,
    ...[page - 1, page, page + 1].filter((n) => n > 0 && n <= pages),
  ]);
  if (page <= 3) [2, 3, 4, 5].forEach((n) => selected.add(n));
  if (page >= pages - 2)
    [pages - 4, pages - 3, pages - 2, pages - 1].forEach((n) =>
      selected.add(n)
    );
  const result: (number | "ellipsis")[] = [];
  for (const number of [...selected].toSorted((a, b) => a - b)) {
    const last = result.at(-1);
    if (typeof last === "number" && number - last > 1) result.push("ellipsis");
    result.push(number);
  }
  return result;
}
