import {
  ChartBarIcon,
  ClipboardTextIcon,
  StorefrontIcon,
  PackageIcon,
  UsersIcon,
  UserGearIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { isAdministrator } from "@sales-visit/contracts";

import type { Account } from "@/features/auth/session";

export const navigation = [
  {
    title: "Dashboard",
    to: "/workspace",
    icon: ChartBarIcon,
    group: "Ruang kerja",
  },
  {
    title: "Buat Laporan Kunjungan",
    to: "/visits/new",
    icon: ClipboardTextIcon,
    group: "Ruang kerja",
  },
  {
    title: "Dashboard",
    to: "/overview",
    icon: ChartBarIcon,
    group: "Monitoring",
  },
  {
    title: "Jadwal Kunjungan",
    to: "/schedules",
    icon: ClipboardTextIcon,
    group: "Monitoring",
  },
  {
    title: "Daftar Kunjungan",
    to: "/visits",
    icon: ClipboardTextIcon,
    group: "Monitoring",
  },
  {
    title: "Laporan Stok",
    to: "/stock-reports",
    icon: PackageIcon,
    group: "Monitoring",
  },
  {
    title: "Daftar Outlet",
    to: "/outlets",
    icon: StorefrontIcon,
    group: "Data/Referensi",
  },
  {
    title: "Daftar Sales Force",
    to: "/directory",
    kind: "sales-force",
    icon: UsersIcon,
    group: "Data/Referensi",
  },
  {
    title: "Daftar Produk",
    to: "/directory",
    kind: "products",
    icon: PackageIcon,
    group: "Data/Referensi",
  },
  {
    title: "Kelola Sales Force",
    to: "/master/sales-force",
    icon: UsersIcon,
    group: "Administrasi",
  },
  {
    title: "Pengguna & Akses",
    to: "/users",
    icon: UserGearIcon,
    group: "Administrasi",
  },
  {
    title: "Penugasan Supervisor",
    to: "/supervisor-assignments",
    icon: TreeStructureIcon,
    group: "Administrasi",
  },
] as const;
export function navigationActive(
  item: (typeof navigation)[number],
  pathname: string,
  kind: string
) {
  if ("kind" in item) return pathname === "/directory" && kind === item.kind;
  return (
    pathname === item.to ||
    (pathname.startsWith(`${item.to}/`) &&
      !(item.to === "/visits" && pathname === "/visits/new"))
  );
}

export function navigationFor(role: Account["role"] | undefined) {
  if (!role) return [];
  return navigation.filter((item) =>
    role === "sales_force"
      ? [
          "/workspace",
          "/schedules",
          "/visits/new",
          "/stock-reports/new",
          "/stock-reports",
          "/visits",
          "/outlets",
        ].includes(item.to) ||
        ("kind" in item && item.kind !== "sales-force")
      : !["/workspace", "/visits/new", "/stock-reports/new"].includes(
          item.to
        ) &&
        (item.group !== "Administrasi" || isAdministrator(role))
  );
}
