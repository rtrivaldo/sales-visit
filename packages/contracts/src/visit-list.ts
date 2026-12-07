import { z } from "zod";

export const visitSortFields = [
  "outletName",
  "salesForceName",
  "visitedAt",
  "digiposBalance",
  "reportingPeriod",
  "totalPurchase",
  "submissionChannel",
  "stockReportCount",
] as const;
export const visitListSortSchema = z.object({
  sort: z.enum(visitSortFields).default("visitedAt"),
  direction: z.enum(["asc", "desc"]).default("desc"),
});
export type VisitSort = z.infer<typeof visitListSortSchema>["sort"];
export const VISIT_PAGE_SIZE = 25;
export const VISIT_MAX_OFFSET = 100000;
