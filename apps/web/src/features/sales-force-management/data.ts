import {
  salesForceConsoleQuerySchema,
  type SalesForceConsoleRecord,
  type SalesForceConsolePage,
  type AssignedOutletPage,
} from "@sales-visit/contracts";

import {
  api,
  accountCacheKey,
  SessionChangedError,
  ApiError,
} from "@/features/auth/session";

export type ManagedSalesForce = SalesForceConsoleRecord;
export type MasterPage = SalesForceConsolePage & { scope: string };
export function masterSearch(search: Record<string, unknown>) {
  return {
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
    after: typeof search.after === "string" ? search.after : "",
    account:
      salesForceConsoleQuerySchema.shape.account.safeParse(search.account)
        .data ?? "all",
    supervisor:
      salesForceConsoleQuerySchema.shape.supervisor.safeParse(search.supervisor)
        .data ?? "all",
    outlet:
      salesForceConsoleQuerySchema.shape.outlet.safeParse(search.outlet).data ??
      "all",
    page:
      salesForceConsoleQuerySchema.shape.page.safeParse(search.page).data ?? 1,
  };
}
export async function loadMaster(
  search: ReturnType<typeof masterSearch>,
  signal?: AbortSignal
): Promise<MasterPage> {
  const scope = accountCacheKey(),
    page = await api<SalesForceConsolePage>(
      "/admin/sales-force?" +
        new URLSearchParams({
          ...search,
          page: String(search.page),
          view: "management",
        }),
      { signal }
    );
  signal?.throwIfAborted();
  if (scope !== accountCacheKey())
    throw new SessionChangedError("Akun berubah; data lama diabaikan.");
  return { ...page, scope };
}
export function memberDetailSearch(input: Record<string, unknown>) {
  return {
    id:
      typeof input.id === "string" && input.id.length <= 16384 ? input.id : "",
    tab: (["info", "outlets", "settings"].includes(String(input.tab))
      ? input.tab
      : "info") as "info" | "outlets" | "settings",
    q: typeof input.q === "string" ? input.q.slice(0, 200) : "",
    page:
      salesForceConsoleQuerySchema.shape.page.safeParse(input.page).data ?? 1,
  };
}
export async function loadMemberDetail(
  id: string,
  search: ReturnType<typeof memberDetailSearch>,
  signal: AbortSignal
) {
  if (!id || id.length > 16384)
    throw new ApiError(400, { error: "Kode Sales Force wajib diisi." });
  const scope = accountCacheKey(),
    [members, outlets] = await Promise.all([
      api<SalesForceConsolePage>(
        "/admin/sales-force?" + new URLSearchParams({ view: "management", id }),
        { signal }
      ),
      search.tab === "outlets"
        ? api<AssignedOutletPage>(
            "/admin/sales-force/outlet-assignments?" +
              new URLSearchParams({
                id,
                q: search.q,
                page: String(search.page),
              }),
            { signal }
          )
        : Promise.resolve(null),
    ]);
  signal.throwIfAborted();
  if (scope !== accountCacheKey())
    throw new SessionChangedError("Akun berubah; data lama diabaikan.");
  if (!members.items[0])
    throw new ApiError(404, { error: "Sales Force tidak ditemukan." });
  return { member: members.items[0], outlets, scope };
}
export const validMasterText = (value: string, max: number) =>
  value.length > 0 &&
  value.length <= max &&
  value.trim() === value &&
  !/[\p{Cc}\p{Cf}]/u.test(value);
export const referenceLabels: Record<string, string> = {
  account: "akun Telegram (termasuk nonaktif)",
  assignment: "penugasan Supervisor",
  assignment_history: "riwayat penugasan",
  schedule: "jadwal kunjungan",
  visit: "kunjungan",
  stock_report: "laporan stok",
  telegram_draft: "draf kunjungan Telegram",
};
export const accountStatusLabels: Record<string, string> = {
  pending: "Menunggu persetujuan",
  active: "Aktif",
  rejected: "Ditolak",
  disabled: "Nonaktif",
};
