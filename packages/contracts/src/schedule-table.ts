import { z } from "zod";

import { identifierSchema } from "./shared.ts";
import type { WebSchedulePage } from "./summary.ts";

export const scheduleSortFields = [
  "salesForceName",
  "salesForceId",
  "outletName",
  "outletId",
  "outletBusinessId",
  "outletNoRs",
  "weekday",
  "status",
] as const;
export const scheduleTableQuerySchema = z.object({
  q: z
    .string()
    .max(200)
    .refine(
      (value) =>
        ![...value].some(
          (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127
        )
    )
    .default("")
    .transform((value) => value.trim().replace(/\s+/g, " ")),
  weekday: z
    .enum(["today", "all", "1", "2", "3", "4", "5", "6", "7"])
    .default("today"),
  salesForceId: identifierSchema.optional(),
  status: z.enum(["all", "pending", "completed"]).default("all"),
  sort: z.enum(scheduleSortFields).default("outletName"),
  direction: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
export type ScheduleTableQuery = z.infer<typeof scheduleTableQuerySchema>;
export type ScheduleSort = ScheduleTableQuery["sort"];
export interface ScheduleDaySummary {
  weekday: number;
  total: number;
  completed: number;
}
export interface ScheduleMonitoringSummary {
  totalSalesForce: number;
  totalOutlets: number;
  totalSchedules: number;
  completedSchedules: number;
  pendingSchedules: number;
}
export interface ScheduleTablePage extends WebSchedulePage {
  // Management-only, independent of every table filter and pagination.
  summary?: ScheduleMonitoringSummary;
  total: number;
  page: number;
  pageSize: number;
  days: ScheduleDaySummary[];
}
export const SCHEDULE_PAGE_SIZE = 50;
