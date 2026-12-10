import { z } from "zod";

import type { BotActor } from "./identity.ts";
import { planningIdSchema } from "./planning.ts";
import { productSchema } from "./product.ts";
import { stockReportItemSchema } from "./stock-report.ts";
import { createVisitSchema } from "./write.ts";

export const visitWizardInputSchema = z
  .strictObject({
    messageId: z.number().int().positive().safe(),
    action: z.enum(["start", "cancel", "confirm", "answer", "peek"]),
    field: z
      .enum([
        "outlet",
        "time",
        "notes",
        "followUp",
        "stockChoice",
        "stockItems",
      ])
      .optional(),
    value: z.string().max(2000).optional(),
    // Optional for backwards-compatible text entry; inline buttons must pin both.
    draftKey: z.uuid().optional(),
    revision: z.number().int().nonnegative().safe().optional(),
    // A demo keyboard can never fall through to a real draft after logout.
    demo: z.literal(true).optional(),
  })
  .refine(
    (input) =>
      (input.draftKey === undefined) === (input.revision === undefined),
    "Draft key and revision must be supplied together"
  );
export type VisitWizardInput = z.infer<typeof visitWizardInputSchema>;
export const visitDraftPayloadSchema = createVisitSchema
  .extend({
    stockMode: z.enum(["include", "skip"]).optional(),
    stockItems: z.array(stockReportItemSchema.strict()).max(100).optional(),
    stockCatalog: z
      .array(productSchema.pick({ id: true, name: true }))
      .max(100)
      .optional(),
    stockCatalogQuery: z.string().max(200).optional(),
    stockCatalogNext: planningIdSchema.nullable().optional(),
    outletId: planningIdSchema,
    outletName: z.string(),
    outletBusinessId: z.string().optional(),
    notes: z.string().max(1000).optional(),
    followUp: z.string().max(1000).optional(),
  })
  .partial();
export type VisitDraftPayload = z.infer<typeof visitDraftPayloadSchema>;
export type VisitDraftStep =
  | "outlet"
  | "time"
  | "notes"
  | "followUp"
  | "stockChoice"
  | "stockItems"
  | "review"
  | "submitting"
  | "submitted"
  | "cancelled"
  | "expired";
export interface VisitDraftView {
  simulation?: true;
  demo?: true;
  draftKey: string;
  revision: number;
  step: VisitDraftStep;
  payload: VisitDraftPayload;
  expiresAt: number;
  visitId: string | null;
}
export type VisitWizardResult =
  | {
      ok: true;
      data: {
        draft: VisitDraftView | null;
        notice?:
          | "stale"
          | "invalid_input"
          | "product_inactive"
          | "outlet_missing"
          | "link_changed"
          | "busy";
      };
    }
  | {
      ok: false;
      code: "invalid" | "forbidden" | "unavailable" | "demo_expired";
    };
export interface BotVisitService {
  visitWizard(actor: BotActor, input: unknown): Promise<VisitWizardResult>;
}
