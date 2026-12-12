import type { Account } from "@/features/auth/session";

import { navigationFor, type navigation } from "./navigation";

type Item = (typeof navigation)[number];
interface BreadcrumbPageConfig {
  title: string;
  parent: { title: string };
  list?: {
    title: string;
    to: Item["to"];
    kind?: "sales-force" | "products" | "stock-reports";
  };
}
export function dashboardBreadcrumb(
  pathname: string,
  role: Account["role"] | undefined,
  kind = "sales-force"
): BreadcrumbPageConfig | null {
  const path = pathname.replace(/\/+$/, "");
  const items = navigationFor(role);
  const exact = items.find(
    (item) =>
      item.to === path &&
      (item.to !== "/directory" || ("kind" in item && item.kind === kind))
  );
  if (exact) return { title: exact.title, parent: { title: exact.group } };
  if (path === "/master/sales-force/detail") {
    const master = items.find((item) => item.to === "/master/sales-force");
    return master
      ? {
          title: "Detail Sales Force",
          parent: { title: master.group },
          list: { title: master.title, to: master.to },
        }
      : null;
  }
  // Exact creation routes must not fall through to a detail route for other roles.
  if (["/visits/new", "/stock-reports/new"].includes(path)) return null;
  const detail = /^\/(visits|outlets)\/[^/]+$/.exec(path);
  if (!detail) return null;
  const section = detail[1];
  const menu = items.find((item) => item.to === `/${section}`);
  if (!menu) return null;
  return {
    title:
      section === "visits"
        ? "Detail Kunjungan"
        : section === "outlets"
          ? "Detail Outlet"
          : "Detail Laporan Stok",
    parent: { title: menu.group },
    list: {
      title: menu.title,
      to: menu.to,
      ...("kind" in menu ? { kind: menu.kind } : {}),
    },
  };
}
