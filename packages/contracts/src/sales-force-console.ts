import { z } from "zod";

import { planningIdSchema, weekdaySchema } from "./planning.ts";
export const salesForceConsoleQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  account: z
    .enum(["all", "active", "pending", "disabled", "rejected", "unlinked"])
    .default("all"),
  supervisor: z.enum(["all", "assigned", "unassigned"]).default("all"),
  outlet: z.enum(["all", "assigned", "unassigned"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  id: z.string().max(16384).optional(),
  after: z.string().max(16384).optional(),
});
export const salesForceOutletQuerySchema = z.object({
  id: z.string().min(1).max(16384),
  q: z.string().trim().max(200).default(""),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
const expected = z
  .object({
    id: planningIdSchema,
    weekday: weekdaySchema,
    updatedAt: z.number().int().safe(),
  })
  .strict();
export const outletAssignmentChangeSchema = z
  .object({
    requestId: z.uuid(),
    salesForceId: planningIdSchema,
    outletId: planningIdSchema,
    targetSalesForceId: planningIdSchema,
    weekdays: z
      .array(weekdaySchema)
      .max(7)
      .refine((v) => new Set(v).size === v.length),
    expected: z
      .array(expected)
      .min(1)
      .max(7)
      .refine(
        (v) =>
          new Set(v.map((s) => s.id)).size === v.length &&
          new Set(v.map((s) => s.weekday)).size === v.length
      ),
  })
  .strict()
  .refine(
    (v) => v.weekdays.length > 0 || v.salesForceId === v.targetSalesForceId
  );
export interface SalesForceConsoleRecord {
  id: string;
  name: string;
  createdAt: number;
  accountStatus: string | null;
  supervisorUserId: string | null;
  supervisorName: string | null;
  supervisorStatus: string | null;
  supervisorRole: string | null;
  outletCount: number;
  scheduleCount: number;
  references: string[];
}
export interface SalesForceConsoleSummary {
  total: number;
  activeAccounts: number;
  withoutSupervisor: number;
  withoutOutlets: number;
}
export interface SalesForceConsolePage {
  items: SalesForceConsoleRecord[];
  total: number;
  page: number;
  next: string | null;
  summary: SalesForceConsoleSummary;
}
export interface AssignedOutlet {
  id: string;
  name: string;
  businessId: string | null;
  noRs: string | null;
  schedules: { id: string; weekday: number; updatedAt: number }[];
}
export interface AssignedOutletPage {
  items: AssignedOutlet[];
  total: number;
  page: number;
}
