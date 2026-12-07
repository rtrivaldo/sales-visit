import { z } from "zod";

import type { VisitListItem, ReadPage } from "./dashboard.ts";
import type { OutletDetail } from "./planning.ts";
import { identifierSchema } from "./shared.ts";
import { visitListSortSchema } from "./visit-list.ts";

const date = z.iso.date().optional();
export const outletSortFields = [
  "name",
  "businessId",
  "noRs",
  "assignedSalesForceCount",
  "totalVisits",
  "latestVisitAt",
  "visitedInPeriod",
] as const;
export const outletPeriodSchema = z.object({
  period: z.enum(["current", "previous", "custom", "all"]).default("current"),
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(1970).max(9999).optional(),
});
const periodValid = (v: { period: string; month?: number; year?: number }) =>
  v.period !== "custom" || (!!v.month && !!v.year);
export const outletDirectoryQuerySchema = z
  .object({
    ...outletPeriodSchema.shape,
    q: z
      .string()
      .max(200)
      .refine(
        (v) =>
          ![...v].some(
            (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127
          )
      )
      .default("")
      .transform((v) => v.trim()),
    salesForceId: identifierSchema.optional(),
    status: z.enum(["all", "visited", "pending"]).default("all"),
    scheduled: z.enum(["all", "yes", "no"]).default("all"),
    sort: z.enum(outletSortFields).default("name"),
    direction: z.enum(["asc", "desc"]).default("asc"),
    page: z.coerce.number().int().min(1).max(4001).default(1),
  })
  .refine((v) => periodValid(v) && v.period !== "all", {
    message: "Invalid directory period",
  });
export const outletDashboardQuerySchema = z
  .object({
    ...outletPeriodSchema.shape,
    tab: z
      .enum(["overview", "schedules", "visits", "stock"])
      .default("overview"),
    schedulePage: z.coerce.number().int().min(1).max(4001).default(1),
    scheduleSort: z
      .enum(["salesForceName", "salesForceId", "weekday", "status"])
      .default("weekday"),
    scheduleDirection: z.enum(["asc", "desc"]).default("asc"),
    reportPage: z.coerce.number().int().min(1).max(4001).default(1),
    reportFrom: date,
    reportTo: date,
    reportMember: identifierSchema.optional(),
    reportLinked: z.enum(["all", "linked", "standalone"]).default("all"),
  })
  .refine(
    (v) =>
      periodValid(v) &&
      (!v.reportFrom || !v.reportTo || v.reportFrom <= v.reportTo)
  );
export type OutletDirectoryQuery = z.infer<typeof outletDirectoryQuerySchema>;
export type OutletDashboardQuery = z.infer<typeof outletDashboardQuerySchema>;
export type OutletSort = OutletDirectoryQuery["sort"];
export const OUTLET_PAGE_SIZE = 25;
export interface OutletDirectoryItem {
  id: string;
  name: string;
  businessId: string | null;
  noRs: string | null;
  assignedSalesForceCount: number;
  totalVisits: number;
  latestVisitAt: string | null;
  visitedInPeriod: boolean;
}
export interface OutletPeriod {
  label: string;
  from: string | null;
  to: string | null;
  trendLabel: string;
}
export interface OutletDirectoryPage extends ReadPage<OutletDirectoryItem> {
  page: number;
  pageSize: number;
  period: OutletPeriod;
}
export interface OutletLatestVisit {
  id: string;
  visitedAt: string;
  reporter: string;
  digiposBalance: number | null;
  cvm: boolean | null;
  voice: boolean | null;
  digital: boolean | null;
}
export interface OutletOverview {
  totalVisits: number;
  totalPurchase: number | null;
  averagePurchase: number | null;
  knownPurchases: number;
  missingPurchases: number;
  purchaseOverflow: boolean;
  stockReports: number;
  latest: OutletLatestVisit | null;
  assignedSalesForceCount: number;
  weekdays: number[];
  trend: {
    bucket: string;
    total: number | null;
    reports: number;
    known: number;
    overflow: boolean;
  }[];
}
export interface OutletScheduleItem {
  id: string;
  salesForceId: string;
  salesForceName: string;
  weekday: number;
  applicableDate: string;
  completedVisitId: string | null;
}
export interface OutletStockItem {
  id: string;
  reportedAt: string;
  reporter: string;
  productCount: number;
  submissionChannel: "web" | "telegram";
  hasVisit: boolean;
  visitId: string | null;
}
export interface OutletDashboard {
  outlet: Pick<OutletDetail, "id" | "name" | "businessId" | "noRs">;
  period: OutletPeriod;
  tab: OutletDashboardQuery["tab"];
  overview?: OutletOverview;
  schedules?: ReadPage<OutletScheduleItem> & {
    page: number;
    days: { weekday: number; total: number }[];
  };
  reports?: ReadPage<OutletStockItem> & { page: number };
}
// Keep Visit history's existing all-time/filtering contract separate from overview period.
export const outletVisitSortSchema = visitListSortSchema;
export type OutletVisitPage = ReadPage<VisitListItem>;
