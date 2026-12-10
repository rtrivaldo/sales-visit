import {
  visitDraftPayloadSchema,
  visitWizardInputSchema,
  visitQuestions,
  parseVisitAnswer,
  visitReportSchema,
  createVisitSchema,
  parseQuantity,
  type BotActor,
  type VisitDraftPayload,
  type VisitDraftStep,
  type VisitDraftView,
  type VisitWizardResult,
} from "@sales-visit/contracts";
import { createDb } from "@sales-visit/db";

import { createVisit, OperationError, submissionId } from "../operations.ts";
import {
  planningBatch as scopedBatch,
  type PlanningStatement,
} from "../planning-access.ts";
import { visitOutletAssignment } from "../visit-outlet-scope.ts";
import type { DemoVisitStore } from "./demo-store.ts";
import { recoverStockSet } from "./inactive-stock-recovery.ts";

// Pin real-draft access at every D1 statement, not only the routing preflight.
// A concurrent demo login must not expose/update the paused real draft. Expired
// demo credentials stay a wizard tombstone until explicit logout or new login.
function planningBatch(
  db: D1Database,
  actor: BotActor,
  policy: "own",
  statements: (guard: string) => PlanningStatement[]
) {
  return scopedBatch(db, actor, policy, (guard) =>
    statements(`(${guard}) AND NOT EXISTS(
    SELECT 1 FROM telegram_demo_sessions ds WHERE ds.telegram_user_id =
      (SELECT t.telegram_user_id FROM telegram_identities t JOIN actor a ON a.userId=t.user_id))
      AND NOT EXISTS(SELECT 1 FROM telegram_realm_routes route WHERE route.telegram_user_id =
      (SELECT t.telegram_user_id FROM telegram_identities t JOIN actor a ON a.userId=t.user_id))`)
  );
}

const TTL = 24 * 3600000;
const active = new Set([
  "outlet",
  "time",
  "notes",
  "followUp",
  "stockChoice",
  "stockItems",
  "review",
]);
export type WizardRow = {
  simulation?: true;
  demo?: true;
  userId: string;
  currentSf: string;
  key: string | null;
  salesForceId: string;
  step: VisitDraftStep;
  payload: string;
  revision: number;
  lastMessage: number;
  expiresAt: number;
  visitId: string | null;
};
type Row = WizardRow;
function readPayload(value: string): VisitDraftPayload {
  try {
    return visitDraftPayloadSchema.parse(JSON.parse(value));
  } catch {
    throw new Error("Invalid stored draft");
  }
}
const view = (row: Row): VisitDraftView | null =>
  row.key
    ? {
        ...(row.simulation ? { simulation: true as const } : {}),
        ...(row.demo ? { demo: true as const } : {}),
        draftKey: row.key,
        revision: row.revision,
        step: row.step,
        payload: readPayload(row.payload),
        expiresAt: row.expiresAt,
        visitId: row.visitId,
      }
    : null;
const success = (
  row: Row,
  notice?:
    | "stale"
    | "invalid_input"
    | "product_inactive"
    | "outlet_missing"
    | "link_changed"
    | "busy"
): VisitWizardResult => ({ ok: true, data: { draft: view(row), notice } });

export class VisitWizard {
  constructor(
    private readonly db: D1Database,
    private readonly demo?: DemoVisitStore
  ) {}

  private async read(actor: BotActor): Promise<Row | undefined> {
    if (this.demo) return this.demo.read(actor);
    const result = await planningBatch(this.db, actor, "own", (guard) => [
      {
        sql: `SELECT u.id AS userId, u.sales_force_id AS currentSf,
        d.submission_key AS key, d.sales_force_id AS salesForceId, d.step,
        d.payload, d.revision, d.last_message AS lastMessage,
        d.expires_at AS expiresAt, d.visit_id AS visitId
        FROM users u JOIN telegram_identities t ON t.user_id = u.id
        LEFT JOIN telegram_visit_drafts d ON d.user_id = u.id
        WHERE t.telegram_user_id = ? AND ${guard}`,
        values: [actor.telegramUserId],
      },
    ]);
    if (!result.ok) {
      if (result.code === "unavailable") throw new Error("storage");
      return undefined;
    }
    return result.data[0]?.results[0] as Row | undefined;
  }

  // Optimistic revision + per-owner private-chat message watermark. A failed CAS
  // never retries the input against a different step. Telegram duplicates can
  // repeat the current prompt, but cannot advance it again.
  private async change(
    actor: BotActor,
    row: Row,
    messageId: number,
    set: string,
    values: (string | number | null)[],
    pin = true
  ) {
    if (this.demo) return this.demo.change(actor, row, messageId, set, values);
    const result = await planningBatch(this.db, actor, "own", (guard) => [
      {
        sql: `UPDATE telegram_visit_drafts SET ${set}, revision = revision + 1,
        last_message = ? WHERE user_id = ? AND submission_key = ?
        AND revision = ? AND last_message < ? AND ${guard}
        ${pin ? "AND sales_force_id = (SELECT salesForceId FROM actor)" : ""}`,
        values: [
          ...values,
          messageId,
          row.userId,
          row.key,
          row.revision,
          messageId,
        ],
      },
    ]);
    if (!result.ok) {
      if (result.code === "unavailable") throw new Error("storage");
      return false;
    }
    return result.data[0]?.meta.changes === 1;
  }

  async handle(actor: BotActor, input: unknown): Promise<VisitWizardResult> {
    const parsed = visitWizardInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "invalid" };
    if (parsed.data.demo && !this.demo)
      return { ok: false, code: "demo_expired" };
    try {
      return await this.transition(actor, parsed.data);
    } catch {
      return { ok: false, code: "unavailable" };
    }
  }

  private async transition(
    actor: BotActor,
    input: ReturnType<typeof visitWizardInputSchema.parse>
  ): Promise<VisitWizardResult> {
    let row = await this.read(actor);
    if (!row) return { ok: false, code: "forbidden" };
    const userId = row.userId;
    const { action, messageId } = input;
    if (action === "peek") return success(row);
    // A button from an older prompt/report cannot answer or cancel a newer one.
    // Confirmation recovery may reuse its review revision only against the same
    // frozen submission; createVisit still enforces its deterministic receipt.
    if (
      input.draftKey !== undefined &&
      (input.draftKey !== row.key ||
        (input.revision !== row.revision &&
          !(
            action === "confirm" &&
            ["submitting", "submitted"].includes(row.step)
          )))
    )
      return success(row, "stale");
    const now = Date.now();
    const expired = row.key && active.has(row.step) && row.expiresAt <= now;

    if (
      action === "start" &&
      (!row.key ||
        ["cancelled", "expired", "submitted"].includes(row.step) ||
        expired)
    ) {
      if (row.key && messageId <= row.lastMessage) return success(row, "stale");
      if (this.demo) {
        await this.demo.start(actor, row, messageId);
        const latest = await this.read(actor);
        return latest ? success(latest) : { ok: false, code: "demo_expired" };
      }
      const key = crypto.randomUUID();
      if (row.key) {
        await this.change(
          actor,
          row,
          messageId,
          "submission_key = ?, sales_force_id = ?, step = 'outlet', payload = '{}', expires_at = ?, visit_id = NULL",
          [key, row.currentSf, now + TTL],
          false
        );
      } else {
        const result = await planningBatch(this.db, actor, "own", (guard) => [
          {
            sql: `INSERT INTO telegram_visit_drafts
            (user_id, submission_key, sales_force_id, step, payload, revision, last_message, expires_at)
            SELECT ?, ?, salesForceId, 'outlet', '{}', 0, ?, ? FROM actor
            WHERE ${guard} ON CONFLICT(user_id) DO NOTHING`,
            values: [userId, key, messageId, now + TTL],
          },
        ]);
        if (!result.ok)
          return {
            ok: false,
            code: result.code === "forbidden" ? "forbidden" : "unavailable",
          };
      }
      const latest = await this.read(actor);
      return latest ? success(latest) : { ok: false, code: "forbidden" };
    }
    if (!row.key) return success(row);

    // Confirmations are recoverable even with the original message ID after a
    // crash between Visit commit and receipt finalization. Never thaw payloads.
    if (action === "confirm" && ["submitting", "submitted"].includes(row.step))
      return this.submit(actor, row);
    if (messageId <= row.lastMessage) return success(row, "stale");
    if (row.step === "submitting") {
      if (action !== "cancel") return success(row, "busy");
      if (this.demo) {
        const id = await submissionId(
          { salesForceId: row.salesForceId, submissionChannel: "telegram" },
          row.key,
          "visit"
        );
        const latest = await this.demo.cancelSubmitting(
          actor,
          row,
          messageId,
          id
        );
        if (!latest) return { ok: false, code: "demo_expired" };
        return latest.step === "submitting"
          ? this.submit(actor, latest)
          : success(latest);
      }
      const id = await submissionId(
        { salesForceId: row.salesForceId, submissionChannel: "telegram" },
        row.key,
        "visit"
      );
      // Cancellation and the guarded Visit INSERT serialize in D1. If the
      // Visit won, cancellation cannot erase its recoverable receipt.
      const frozen = row;
      const result = await planningBatch(this.db, actor, "own", (guard) => [
        {
          sql: `UPDATE telegram_visit_drafts SET step = 'cancelled', payload = '{}',
          revision = revision + 1, last_message = ?
          WHERE user_id = ? AND submission_key = ? AND revision = ?
          AND last_message < ? AND ${guard}
          AND NOT EXISTS (SELECT 1 FROM visits WHERE id = ?)`,
          values: [
            messageId,
            frozen.userId,
            frozen.key,
            frozen.revision,
            messageId,
            id,
          ],
        },
      ]);
      if (!result.ok)
        return {
          ok: false,
          code: result.code === "forbidden" ? "forbidden" : "unavailable",
        };
      const latest = await this.read(actor);
      if (!latest) return { ok: false, code: "forbidden" };
      return latest.step === "submitting"
        ? this.submit(actor, latest)
        : success(latest);
    }
    if (action === "cancel" && active.has(row.step)) {
      await this.change(
        actor,
        row,
        messageId,
        "step = 'cancelled', payload = '{}'",
        [],
        false
      );
    } else if (expired) {
      await this.change(
        actor,
        row,
        messageId,
        "step = 'expired', payload = '{}'",
        [],
        false
      );
    } else if (row.salesForceId !== row.currentSf) {
      return success(row, "link_changed");
    } else if (action === "confirm" && row.step === "review") {
      if (!visitReportSchema.safeParse(readPayload(row.payload)).success) {
        await this.change(actor, row, messageId, "step = 'notes'", []);
        const latest = await this.read(actor);
        return latest
          ? success(latest, "invalid_input")
          : { ok: false, code: "forbidden" };
      }
      const changed = await this.change(
        actor,
        row,
        messageId,
        "step = 'submitting'",
        []
      );
      const latest = await this.read(actor);
      if (!latest) return { ok: false, code: "forbidden" };
      if (
        latest.key === row.key &&
        ["submitting", "submitted"].includes(latest.step)
      )
        return this.submit(actor, latest);
      return success(latest, changed ? undefined : "stale");
    } else if (action === "answer" && active.has(row.step)) {
      const payload = readPayload(row.payload);
      const value = input.value ?? "";
      const expected = row.step === "time" ? "time" : row.step;
      if (
        (input.field !== undefined && input.field !== expected) ||
        !value.trim()
      )
        return success(row, "invalid_input");
      let next: VisitDraftStep;
      if (row.step === "stockChoice") {
        if (/^(y|ya)$/i.test(value)) {
          const products = await this.productPage("");
          if (!products.items.length) return success(row, "invalid_input");
          payload.stockMode = "include";
          payload.stockItems = [];
          payload.stockCatalog = products.items;
          payload.stockCatalogQuery = "";
          payload.stockCatalogNext = products.next;
          next = "stockItems";
        } else if (/^(n|lewati|tidak)$/i.test(value)) {
          payload.stockMode = "skip";
          delete payload.stockReport;
          next = "review";
        } else return success(row, "invalid_input");
      } else if (row.step === "stockItems") {
        if (value.startsWith("/cariproduk ") || value === "/produklanjut") {
          const query =
            value === "/produklanjut"
              ? (payload.stockCatalogQuery ?? "")
              : value.slice("/cariproduk ".length).trim();
          if (
            query.length > 200 ||
            [...query].some(
              (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127
            ) ||
            (value === "/produklanjut" && !payload.stockCatalogNext)
          )
            return success(row, "invalid_input");
          const products = await this.productPage(
            query,
            value === "/produklanjut"
              ? (payload.stockCatalogNext ?? undefined)
              : undefined
          );
          payload.stockCatalog = products.items;
          payload.stockCatalogQuery = query;
          payload.stockCatalogNext = products.next;
          next = "stockItems";
        } else if (/^(selesai|done)$/i.test(value)) {
          if (!payload.stockItems?.length) return success(row, "invalid_input");
          payload.stockReport = {
            reportedAt: payload.visitedAt!,
            items: payload.stockItems,
          };
          next = "review";
        } else {
          const match = /^(.*?)\s+([^\s]+)$/.exec(value.trim());
          const quantity = match ? parseQuantity(match[2]!) : undefined;
          const productId = match?.[1];
          if (
            !productId ||
            quantity === undefined ||
            !(await this.db
              .prepare("SELECT 1 FROM products WHERE id=? AND active=1")
              .bind(productId)
              .first())
          )
            return success(row, "invalid_input");
          const items = (payload.stockItems ?? []).filter(
            (i) => i.productId !== productId
          );
          if (items.length >= 100) return success(row, "invalid_input");
          payload.stockItems = [...items, { productId, quantity }];
          next = "stockItems";
        }
      } else if (row.step === "outlet") {
        // Narrow SF-only lookup for Visit entry, not Outlet management/listing.
        const id = visitDraftPayloadSchema.shape.outletId.safeParse(value);
        if (!id.success) return success(row, "invalid_input");
        let matches: { id: string; name: string; businessId: string }[];
        if (this.demo) matches = await this.demo.outlet(actor, id.data!);
        else {
          const result = await planningBatch(this.db, actor, "own", (guard) => [
            {
              sql: `SELECT id, name, business_id AS businessId FROM outlets WHERE business_id = ? COLLATE NOCASE
                AND ${visitOutletAssignment("(SELECT salesForceId FROM actor)", "outlets.id", false)} AND ${guard} LIMIT 2`,
              values: [id.data!],
            },
          ]);
          if (!result.ok)
            return {
              ok: false,
              code: result.code === "forbidden" ? "forbidden" : "unavailable",
            };
          matches = result.data[0]!.results as typeof matches;
        }
        const outlet = matches[0];
        if (!outlet || matches.length !== 1)
          return success(row, "outlet_missing");
        payload.outletId = outlet.id as string;
        // Bounded snapshot for preview; the key is exact and never truncated.
        payload.outletName = [...String(outlet.name)].slice(0, 256).join("");
        payload.outletBusinessId = outlet.businessId;
        payload.visitedAt = new Date(now).toISOString();
        // Reuse the durable draft's answer state; question position is derived
        // from missing fields, not Worker memory. Legacy steps remain readable.
        next = "notes";
      } else if (
        row.step === "notes" ||
        row.step === "time" ||
        row.step === "followUp"
      ) {
        const question = visitQuestions.find(
          ([key]) => payload[key] === undefined
        );
        if (!question) return success(row, "invalid_input");
        const answer = parseVisitAnswer(question[0], value);
        if (answer === undefined) return success(row, "invalid_input");
        Object.assign(payload, { [question[0]]: answer });
        payload.visitedAt ??= new Date(now).toISOString();
        next = visitQuestions.every(([key]) => payload[key] !== undefined)
          ? payload.stockMode
            ? "review"
            : "stockChoice"
          : "notes";
      } else return success(row, "invalid_input");
      const changed = await this.change(
        actor,
        row,
        messageId,
        "step = ?, payload = ?",
        [next, JSON.stringify(visitDraftPayloadSchema.parse(payload))]
      );
      const latest = await this.read(actor);
      return latest
        ? success(latest, changed ? undefined : "stale")
        : { ok: false, code: "forbidden" };
    } else
      return success(row, action === "start" ? undefined : "invalid_input");
    row = await this.read(actor);
    return row ? success(row) : { ok: false, code: "forbidden" };
  }

  private async productPage(query: string, after = "") {
    const rows = await this.db
      .prepare(
        "SELECT id,name FROM products WHERE active=1 AND id>? AND instr(lower(id||' '||name),lower(?))>0 ORDER BY id LIMIT 26"
      )
      .bind(after, query)
      .all<{ id: string; name: string }>();
    const items = rows.results.slice(0, 25);
    return { items, next: rows.results.length > 25 ? items.at(-1)!.id : null };
  }

  private async submit(actor: BotActor, row: Row): Promise<VisitWizardResult> {
    if (row.salesForceId !== row.currentSf) return success(row, "link_changed");
    if (row.step === "submitted" && row.visitId) return success(row);
    const payload = readPayload(row.payload);
    if (this.demo) {
      // The adapter retains simulation fallback, or invokes the same guarded
      // createVisit operation as Web when writable development is authorized.
      const report = visitReportSchema.safeParse(payload);
      const parsed = report.success
        ? createVisitSchema.safeParse({
            ...report.data,
            outletId: payload.outletId,
            visitedAt: payload.visitedAt,
            notes: payload.notes,
            followUp: payload.followUp,
            stockReport: payload.stockReport,
          })
        : null;
      if (!parsed?.success) return success(row, "invalid_input");
      try {
        const latest = await this.demo.confirm(actor, row, parsed.data);
        if (!latest) return { ok: false, code: "demo_expired" };
        if (latest.key !== row.key) return success(latest, "stale");
        return success(
          latest,
          latest.step === "submitted" ? undefined : "outlet_missing"
        );
      } catch (error) {
        if (error instanceof OperationError) {
          if (error.status === 404) return success(row, "outlet_missing");
          if (error.status === 401) return { ok: false, code: "demo_expired" };
          if (error.status === 400) {
            const latest = await this.demo.recoverProducts(actor, row);
            if (!latest) return { ok: false, code: "demo_expired" };
            if (latest.step === "submitting") return this.submit(actor, latest);
            return success(latest, "product_inactive");
          }
        }
        throw error;
      }
    }
    try {
      const report = visitReportSchema.safeParse(payload);
      let visitId: string;
      if (!report.success) {
        // Recover receipts committed by the pre-upgrade wizard without
        // fabricating financial fields or replaying a now-invalid old write.
        const id = await submissionId(
          { salesForceId: row.currentSf, submissionChannel: "telegram" },
          row.key,
          "visit"
        );
        const existing = await planningBatch(this.db, actor, "own", (guard) => [
          {
            sql: `SELECT id FROM visits WHERE id = ? AND sales_force_id = (SELECT salesForceId FROM actor) AND ${guard}`,
            values: [id],
          },
        ]);
        if (!existing.ok)
          return {
            ok: false,
            code: existing.code === "forbidden" ? "forbidden" : "unavailable",
          };
        if (!existing.data[0]?.results.length)
          return success(row, "invalid_input");
        visitId = id;
      } else {
        const result = await createVisit(
          createDb(this.db),
          {
            salesForceId: row.currentSf,
            submissionChannel: "telegram",
          },
          row.key,
          {
            ...report.data,
            outletId: payload.outletId,
            visitedAt: payload.visitedAt,
            notes: payload.notes,
            followUp: payload.followUp,
            stockReport: payload.stockReport,
          },
          {
            telegramUserId: actor.telegramUserId,
            userId: row.userId,
            draftKey: row.key!,
          }
        );
        visitId = result.data.id;
      }
      // Separate recoverable finalization. A failed write leaves submitting and
      // the immutable UUID/payload; the next confirmation replays createVisit.
      const final = await planningBatch(this.db, actor, "own", (guard) => [
        {
          sql: `UPDATE telegram_visit_drafts SET step = 'submitted', visit_id = ?, revision = revision + 1
          WHERE user_id = ? AND submission_key = ? AND step = 'submitting'
          AND sales_force_id = (SELECT salesForceId FROM actor) AND ${guard}`,
          values: [visitId, row.userId, row.key],
        },
      ]);
      if (!final.ok)
        return {
          ok: false,
          code: final.code === "forbidden" ? "forbidden" : "unavailable",
        };
      return success({ ...row, step: "submitted", visitId });
    } catch (error) {
      if (error instanceof OperationError) {
        if (error.status === 401) return { ok: false, code: "forbidden" };
        if (error.status === 404) return success(row, "outlet_missing");
        if (error.status === 400) {
          const id = await submissionId(
            { salesForceId: row.currentSf, submissionChannel: "telegram" },
            row.key,
            "visit"
          );
          const result = await planningBatch(this.db, actor, "own", (guard) => [
            {
              sql: `UPDATE telegram_visit_drafts SET ${recoverStockSet} WHERE user_id=? AND submission_key=? AND revision=? AND step='submitting' AND NOT EXISTS(SELECT 1 FROM visits WHERE id=?) AND ${guard}`,
              values: [row.userId, row.key, row.revision, id],
            },
          ]);
          if (!result.ok) return { ok: false, code: "forbidden" };
          const latest = await this.read(actor);
          if (!latest) return { ok: false, code: "forbidden" };
          if (latest.step === "submitting") return this.submit(actor, latest);
          return success(latest, "product_inactive");
        }
      }
      throw error;
    }
  }
}
