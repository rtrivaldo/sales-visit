import { z } from "zod";

import { planningIdSchema, weekdaySchema } from "./planning.ts";
const id = planningIdSchema;
const ids = z
  .array(id)
  .min(1)
  .max(25)
  .refine((a) => new Set(a).size === a.length);
export const scheduleBatchSchema = z
  .object({
    requestId: z.uuid(),
    salesForceId: id,
    outletIds: ids,
    weekdays: z
      .array(weekdaySchema)
      .min(1)
      .max(7)
      .refine((a) => new Set(a).size === a.length),
  })
  .strict()
  .refine((v) => v.outletIds.length * v.weekdays.length <= 100, {
    message: "Maksimal 100 kombinasi per transaksi.",
  });
export const scheduleExpectedSchema = z
  .object({
    salesForceId: id,
    outletId: id,
    weekday: weekdaySchema,
    updatedAt: z.number().int().safe(),
  })
  .strict();
export const scheduleEditSchema = z
  .object({
    requestId: z.uuid(),
    expected: scheduleExpectedSchema,
    salesForceId: id,
    outletId: id,
    weekday: weekdaySchema,
  })
  .strict();
export const scheduleRemoveSchema = z
  .object({ requestId: z.uuid(), expected: scheduleExpectedSchema })
  .strict();
export const managementReadSchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .refine((v) => ![...v].some((c) => c.charCodeAt(0) < 32))
    .default(""),
  after: id.optional(),
  salesForceId: id.optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
export const productNameSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(1, "Nama Produk wajib diisi.")
      .max(256, "Maksimal 256 karakter.")
      .refine(
        (v) =>
          ![...v].some(
            (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127
          ) && !/[\p{Cf}]/u.test(v),
        "Nama Produk mengandung karakter tidak valid."
      )
  );
export const productCreateSchema = z
  .object({ requestId: z.uuid(), name: productNameSchema })
  .strict();
export const productEditSchema = z
  .object({
    requestId: z.uuid(),
    expectedRevision: z.number().int().min(0),
    name: productNameSchema,
  })
  .strict();
export const productStatusSchema = z
  .object({
    requestId: z.uuid(),
    expectedRevision: z.number().int().min(0),
    active: z.boolean(),
  })
  .strict();
export const productManagementQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  sort: z.enum(["name", "active", "updatedAt"]).default("name"),
  direction: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
export type ScheduleBatch = z.infer<typeof scheduleBatchSchema>;
export interface AssignmentMember {
  id: string;
  name: string;
  supervisorName: string | null;
}
export interface AssignmentOutlet {
  id: string;
  name: string;
  businessId: string | null;
  noRs: string | null;
  weekdays: number[];
}
export interface SelectionPage<T> {
  items: T[];
  next: string | null;
}
export interface SchedulePreview {
  requested: number;
  existing: number;
  created: number;
}
export interface WorkloadRow {
  id: string;
  name: string;
  days: number[];
  total: number;
}
export interface WorkloadPage {
  items: WorkloadRow[];
  total: number;
  page: number;
  days: number[];
  weeklyTotal: number;
}
export interface ManagedProduct {
  id: string;
  name: string;
  active: boolean;
  updatedAt: string | null;
  revision: number;
}
export interface ProductManagementPage {
  items: ManagedProduct[];
  total: number;
  page: number;
}
export interface ManagementResult {
  requestId: string;
  changed: number;
  existing: number;
  replayed: boolean;
}
