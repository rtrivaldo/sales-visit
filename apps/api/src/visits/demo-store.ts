import type { BotActor } from "@sales-visit/contracts";
import { createDb } from "@sales-visit/db";

import { dedicatedDemoSql } from "../database-context.ts";
import { demoEligibility } from "../demo-auth.ts";
import { createVisit, submissionId, OperationError } from "../operations.ts";
import { visitOutletAssignment } from "../visit-outlet-scope.ts";
import { recoverStockSet } from "./inactive-stock-recovery.ts";
import type { WizardRow } from "./wizard.ts";

// Constructed only from a live D1 credential by the API's demo routing boundary.
export interface DemoVisitSession {
  key: string;
  userId: string;
  salesForceId: string;
  expiresAt: number;
}

/** Session-isolated adapter for the shared VisitWizard state machine.
 * All statements pin the session generation, selected persona and expiry. */
export class DemoVisitStore {
  constructor(
    private readonly db: D1Database,
    private readonly session: DemoVisitSession,
    private readonly capabilities = { writable: false, environment: "local" }
  ) {}

  private guard = `EXISTS(SELECT 1 FROM telegram_demo_sessions session
    JOIN users u ON u.id=session.user_id
    JOIN sales_force sf ON sf.id=u.sales_force_id
    WHERE session.telegram_user_id=? AND session.session_key=? AND u.id=?
      AND sf.id=? AND u.role='sales_force'
      AND session.expires_at>unixepoch('subsec')*1000 AND ${dedicatedDemoSql} AND ${demoEligibility})`;
  private values(actor: BotActor) {
    return [
      actor.telegramUserId,
      this.session.key,
      this.session.userId,
      this.session.salesForceId,
    ];
  }
  async read(actor: BotActor): Promise<WizardRow | undefined> {
    const row = await this.db
      .prepare(`SELECT session.telegram_user_id AS userId,
      ? AS currentSf,d.submission_key AS key,d.sales_force_id AS salesForceId,
      d.step,d.payload,d.revision,d.last_message AS lastMessage,
      session.expires_at AS expiresAt,d.visit_id AS visitId
      FROM telegram_demo_sessions session LEFT JOIN telegram_demo_visit_drafts d
        ON d.user_id=session.telegram_user_id AND d.session_key=session.session_key
      WHERE session.telegram_user_id=? AND session.session_key=? AND ${this.guard}`)
      .bind(
        this.session.salesForceId,
        actor.telegramUserId,
        this.session.key,
        ...this.values(actor)
      )
      .first<WizardRow>();
    if (!row) return undefined;
    const persisted = !!row.visitId;
    const simulation =
      !persisted && (!this.capabilities.writable || row.step === "submitted");
    return {
      ...row,
      ...(simulation ? { simulation: true as const } : { demo: true as const }),
    };
  }
  async change(
    actor: BotActor,
    row: WizardRow,
    messageId: number,
    set: string,
    values: (string | number | null)[]
  ) {
    const result = await this.db
      .prepare(`UPDATE telegram_demo_visit_drafts SET ${set},
      revision=revision+1,last_message=? WHERE user_id=? AND session_key=?
      AND submission_key=? AND revision=? AND last_message<? AND ${this.guard}`)
      .bind(
        ...values,
        messageId,
        actor.telegramUserId,
        this.session.key,
        row.key,
        row.revision,
        messageId,
        ...this.values(actor)
      )
      .run();
    return result.meta.changes === 1;
  }
  async start(actor: BotActor, row: WizardRow, messageId: number) {
    const key = crypto.randomUUID();
    if (row.key) {
      await this.change(
        actor,
        row,
        messageId,
        "submission_key=?,sales_force_id=?,step='outlet',payload='{}',expires_at=?,visit_id=NULL",
        [key, this.session.salesForceId, this.session.expiresAt]
      );
    } else {
      await this.db
        .prepare(`INSERT INTO telegram_demo_visit_drafts
        (user_id,session_key,submission_key,sales_force_id,step,payload,revision,last_message,expires_at)
        SELECT ?,?,?,?,'outlet','{}',0,?,? WHERE ${this.guard} ON CONFLICT(user_id) DO NOTHING`)
        .bind(
          actor.telegramUserId,
          this.session.key,
          key,
          this.session.salesForceId,
          messageId,
          this.session.expiresAt,
          ...this.values(actor)
        )
        .run();
    }
  }
  async outlet(actor: BotActor, businessId: string) {
    return (
      await this.db
        .prepare(`SELECT id,name,business_id AS businessId FROM outlets
      WHERE business_id=? COLLATE NOCASE
        AND ${visitOutletAssignment("?", "outlets.id", true)} AND ${this.guard} LIMIT 2`)
        .bind(businessId, this.session.salesForceId, ...this.values(actor))
        .all<{ id: string; name: string; businessId: string }>()
    ).results;
  }
  async cancelSubmitting(
    actor: BotActor,
    row: WizardRow,
    messageId: number,
    visitId: string
  ) {
    await this.db
      .prepare(`UPDATE telegram_demo_visit_drafts
      SET step='cancelled',payload='{}',revision=revision+1,last_message=?
      WHERE user_id=? AND session_key=? AND submission_key=? AND revision=?
        AND last_message<? AND step='submitting'
        AND NOT EXISTS(SELECT 1 FROM visits WHERE id=?) AND ${this.guard}`)
      .bind(
        messageId,
        actor.telegramUserId,
        this.session.key,
        row.key,
        row.revision,
        messageId,
        visitId,
        ...this.values(actor)
      )
      .run();
    return this.read(actor);
  }
  async recoverProducts(actor: BotActor, row: WizardRow) {
    const id = await submissionId(
      {
        salesForceId: this.session.salesForceId,
        submissionChannel: "telegram",
      },
      row.key,
      "visit"
    );
    await this.db
      .prepare(
        `UPDATE telegram_demo_visit_drafts SET ${recoverStockSet} WHERE user_id=? AND session_key=? AND submission_key=? AND revision=? AND step='submitting' AND NOT EXISTS(SELECT 1 FROM visits WHERE id=?) AND ${this.guard}`
      )
      .bind(
        actor.telegramUserId,
        this.session.key,
        row.key,
        row.revision,
        id,
        ...this.values(actor)
      )
      .run();
    return this.read(actor);
  }
  async confirm(
    actor: BotActor,
    row: WizardRow,
    input: {
      outletId: string;
      stockReport?: { items: { productId: string }[] };
    }
  ) {
    // Never promote a completed simulation into an operational submission when
    // configuration changes. Start a new draft to create a persisted report.
    if (row.step === "submitted" && !row.visitId) return this.read(actor);
    let visitId: string | null = null;
    if (
      !this.capabilities.writable &&
      input.stockReport &&
      (await this.db
        .prepare(
          `SELECT 1 FROM json_each(?) item LEFT JOIN products p ON p.id=item.value WHERE p.id IS NULL OR p.active<>1 LIMIT 1`
        )
        .bind(JSON.stringify(input.stockReport.items.map((i) => i.productId)))
        .first())
    )
      throw new OperationError(400, "Produk nonaktif.");
    if (this.capabilities.writable) {
      const result = await createVisit(
        createDb(this.db),
        {
          salesForceId: this.session.salesForceId,
          submissionChannel: "telegram",
          demo: {
            userId: this.session.userId,
            actorId: `telegram:${actor.telegramUserId}`,
            sessionId: this.session.key,
            environment: this.capabilities.environment,
          },
        },
        row.key,
        input,
        {
          telegramUserId: actor.telegramUserId,
          userId: this.session.userId,
          draftKey: row.key!,
          demoSessionKey: this.session.key,
        }
      );
      visitId = result.data.id;
    }
    if (row.step !== "submitted") {
      await this.db
        .prepare(`UPDATE telegram_demo_visit_drafts SET step='submitted',visit_id=?,revision=revision+1
        WHERE user_id=? AND session_key=? AND submission_key=? AND revision=? AND step='submitting'
        AND ${visitOutletAssignment("?", "?", true)} AND ${this.guard}`)
        .bind(
          visitId,
          actor.telegramUserId,
          this.session.key,
          row.key,
          row.revision,
          this.session.salesForceId,
          input.outletId,
          ...this.values(actor)
        )
        .run();
    }
    return this.read(actor);
  }
}
