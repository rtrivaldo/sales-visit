import { useSyncExternalStore } from "react";

export interface Account {
  id: string;
  name: string;
  role: "owner" | "admin" | "supervisor" | "sales_force";
  salesForceId: string | null;
  realm?: "real" | "demo";
  demo?: { environment: string; writable: boolean };
}
const key = "sales-visit.web-session";
let account: Account | null = null;
let sessionGeneration = 0;
export const accountCacheKey = () =>
  account
    ? JSON.stringify([
        account.realm ?? (account.demo ? "demo" : "real"),
        account.id,
        account.role,
        account.salesForceId,
        account.demo?.writable ?? null,
        sessionGeneration,
      ])
    : `anonymous:${sessionGeneration}`;
export class SessionChangedError extends Error {}
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
export const useAccount = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => account
  );
export const currentAccount = () => account;
function token() {
  return sessionStorage.getItem(key);
}
export function clearSession() {
  sessionStorage.removeItem(key);
  sessionGeneration++;
  account = null;
  notify();
}
export class SessionExpiredError extends Error {
  constructor() {
    super("Sesi berakhir atau login ditolak. Silakan masuk kembali.");
  }
}
export class ApiError extends Error {
  readonly status: number;
  readonly details: unknown;
  constructor(status: number, details: unknown = null) {
    super(
      status === 403
        ? "Akses tidak diizinkan."
        : "Layanan tidak tersedia. Silakan coba lagi."
    );
    this.status = status;
    this.details = details;
  }
}
const base = import.meta.env.VITE_API_URL as string | undefined;
export interface DownloadFile {
  blob: Blob;
  filename: string;
}
export async function api<T>(
  path: string,
  init: RequestInit = {},
  format: "json" | "download" = "json"
): Promise<T> {
  if (
    !base ||
    (!base.startsWith("https://") &&
      !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base))
  )
    throw new Error("Layanan login belum tersedia.");
  const headers = new Headers(init.headers);
  const credential = token(),
    scope = accountCacheKey();
  const unchanged = () => credential === token() && scope === accountCacheKey();
  if (credential) headers.set("Authorization", `Bearer ${credential}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    // Cloudflare Access uses its own cookie; application identity stays Bearer-only.
    credentials: "include",
    signal: init.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  });
  if (!unchanged())
    throw new SessionChangedError("Akun telah berubah. Data lama diabaikan.");
  if (response.status === 401) {
    // An older in-flight request must not clear a freshly issued session.
    if (credential && token() === credential) {
      sessionStorage.setItem("sales-visit.session-ended", "1");
      clearSession();
    }
    throw new SessionExpiredError();
  }
  if (!response.ok) {
    let details: unknown = null;
    try {
      details = await response.json();
    } catch {
      /* Non-JSON failures retain the generic message. */
    }
    if (!unchanged())
      throw new SessionChangedError("Akun telah berubah. Data lama diabaikan.");
    throw new ApiError(response.status, details);
  }
  if (format === "download") {
    const blob = await response.blob();
    if (!unchanged())
      throw new SessionChangedError("Akun telah berubah. Data lama diabaikan.");
    return {
      blob,
      filename:
        /filename="([^"/\\]+)"/.exec(
          response.headers.get("Content-Disposition") ?? ""
        )?.[1] ?? "laporan-kunjungan.xlsx",
    } as T;
  }
  const data = (await response.json()) as T;
  if (!unchanged())
    throw new SessionChangedError("Akun telah berubah. Data lama diabaikan.");
  return data;
}
export async function restoreSession() {
  const credential = token();
  if (!credential) {
    account = null;
    return null;
  }
  try {
    const result = await api<{ account: Account }>("/auth/me");
    if (token() !== credential) return account;
    account = result.account;
    notify();
    return account;
  } catch (error) {
    // Only an authoritative 401 (or no credential) means unauthenticated.
    // Timeouts, transport/JSON failures and other HTTP errors must remain errors,
    // including on a fresh page load where the account cache is still empty.
    if (error instanceof SessionExpiredError && !token()) return null;
    throw error;
  }
}
export async function finishLogin(idToken: string, challenge: string) {
  await loginWith("/auth/telegram", { idToken, challenge });
}
export async function finishDemoLogin(userId: string) {
  await loginWith("/auth/demo/login", { userId });
}
async function loginWith(path: string, input: Record<string, string>) {
  const result = await api<{ token: string; account: Account }>(path, {
    method: "POST",
    body: JSON.stringify(input),
  });
  sessionStorage.setItem(key, result.token);
  sessionGeneration++;
  sessionStorage.removeItem("sales-visit.session-ended");
  account = result.account;
  notify();
}
export async function logout() {
  // Keep the credential on network failure so revocation can be retried.
  await api("/auth/logout", { method: "POST" });
  sessionStorage.removeItem("sales-visit.session-ended");
  clearSession();
}
export function safeReturn(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\/(overview|visits|stock-reports|outlets|directory|supervisor-assignments|users|master\/sales-force)(\/|\?|$)/.test(
      value
    ) ||
    value.includes("\\") ||
    [...value].some((char) => char.charCodeAt(0) < 32)
  )
    return "/overview";
  return value;
}
export const roleLabel = (role: Account["role"]) =>
  ({
    owner: "Owner",
    admin: "Admin",
    supervisor: "Supervisor",
    sales_force: "Sales Force",
  })[role];
