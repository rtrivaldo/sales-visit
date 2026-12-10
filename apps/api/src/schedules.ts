import {
  createScheduleSchema,
  ownScheduleFilterSchema,
  scheduleFilterSchema,
  scheduleDetailSchema,
  visitScheduleSchema,
  type BotActor,
  type PlanningPage,
  type PlanningResult,
  type ScheduleDetail,
  type VisitSchedule,
} from "@sales-visit/contracts";

import { dedicatedDemoSql } from "./database-context.ts";
import { demoSchedulePredicate } from "./demo-data.ts";
import {
  planningBatch,
  webPlanningBatch,
  type PlanningPolicy,
  type PlanningStatement,
} from "./planning-access.ts";

type ScheduleBatch = (
  policy: PlanningPolicy,
  statements: (guard: string) => PlanningStatement[]
) => Promise<PlanningResult<D1Result[]>>;

const fields =
  "id, sales_force_id AS salesForceId, outlet_id AS outletId, weekday, created_at AS createdAt, updated_at AS updatedAt";

// A verified current association is active SF and has no competing account,
// including disabled/reserved links. Scalar subqueries never multiply plans.
const verifiedLinks = `SELECT t.telegram_user_id, u.sales_force_id
  FROM telegram_identities t JOIN users u ON u.id = t.user_id
  JOIN sales_force linked_sf ON linked_sf.id = u.sales_force_id
  WHERE u.status = 'active' AND u.role = 'sales_force'
    AND (SELECT count(*) FROM users claimant WHERE claimant.sales_force_id = u.sales_force_id) = 1`;

export class ScheduleOperations {
  private db: D1Database;
  private demo: boolean;
  constructor(db: D1Database, demo = false) {
    this.db = db;
    this.demo = demo;
  }

  own(
    actor: BotActor,
    input: unknown = {}
  ): Promise<PlanningResult<PlanningPage<ScheduleDetail>>> {
    return this.query(input, true, (policy, statements) =>
      planningBatch(this.db, actor, policy, statements, this.demo)
    );
  }

  list(
    actor: BotActor,
    input: unknown = {}
  ): Promise<PlanningResult<PlanningPage<ScheduleDetail>>> {
    return this.query(input, false, (policy, statements) =>
      planningBatch(this.db, actor, policy, statements, this.demo)
    );
  }

  // Internal authenticated Web adapter; no new Bot RPC authority is accepted.
  web(userId: string, input: unknown, own: boolean, queryText = "") {
    return this.query(
      input,
      own,
      (policy, statements) =>
        webPlanningBatch(this.db, userId, policy, statements),
      queryText
    );
  }

  private async query(
    input: unknown,
    own: boolean,
    batch: ScheduleBatch,
    queryText = ""
  ): Promise<PlanningResult<PlanningPage<ScheduleDetail>>> {
    // Own filters cannot contain any selected SF/Telegram/User identity.
    const parsed = (
      own ? ownScheduleFilterSchema : scheduleFilterSchema
    ).safeParse(input);
    if (!parsed.success) return { ok: false, code: "invalid" };
    const filter = parsed.data;
    // Demo accounts have no Telegram identities; never resolve a real target.
    if (
      this.demo &&
      "telegramUserId" in filter &&
      filter.telegramUserId !== undefined
    )
      return { ok: false, code: "association_unavailable" };
    const salesForceId =
      "salesForceId" in filter && typeof filter.salesForceId === "string"
        ? filter.salesForceId
        : null;
    const telegramUserId =
      "telegramUserId" in filter && typeof filter.telegramUserId === "string"
        ? filter.telegramUserId
        : null;
    const code =
      "salesForceCode" in filter && typeof filter.salesForceCode === "string"
        ? filter.salesForceCode
        : null;
    const codeScope = `(EXISTS (SELECT 1 FROM actor WHERE role IN ('owner','admin')) OR EXISTS (
      SELECT 1 FROM sales_force_supervisors a JOIN actor ON actor.userId = a.supervisor_user_id
      WHERE actor.role = 'supervisor' AND a.sales_force_id = sf.id))`;
    const codeMatch = `SELECT sf.id FROM sales_force sf WHERE sf.id = ? COLLATE NOCASE
      AND (${dedicatedDemoSql} OR sf.demo_only=${this.demo ? 1 : 0}) AND ${codeScope}`;
    // Association availability is sensitive too: out-of-team and unknown
    // Telegram targets must yield the same result, even when no plan matches.
    const target = `SELECT target_link.sales_force_id FROM (${verifiedLinks}) target_link
      WHERE target_link.telegram_user_id = ? AND (
        EXISTS (SELECT 1 FROM actor WHERE role IN ('owner','admin')) OR EXISTS (
          SELECT 1 FROM sales_force_supervisors target_assignment JOIN actor
            ON actor.userId = target_assignment.supervisor_user_id
          WHERE actor.role = 'supervisor'
            AND target_assignment.sales_force_id = target_link.sales_force_id))`;
    const scope = own
      ? "s.sales_force_id = (SELECT salesForceId FROM actor)"
      : `(EXISTS (SELECT 1 FROM actor WHERE role IN ('owner','admin')) OR EXISTS (
          SELECT 1 FROM sales_force_supervisors assignment JOIN actor ON actor.userId = assignment.supervisor_user_id
          WHERE actor.role = 'supervisor' AND assignment.sales_force_id = s.sales_force_id))
        AND (? IS NULL OR s.sales_force_id = ?) AND (? IS NULL OR s.sales_force_id = (${target}))
        AND (? IS NULL OR s.sales_force_id IN (${codeMatch}))`;
    const result = await batch(own ? "own" : "monitoring", (guard) => [
      {
        sql: `SELECT s.id, s.sales_force_id AS salesForceId, s.outlet_id AS outletId,
        s.weekday, s.created_at AS createdAt, s.updated_at AS updatedAt,
        o.name AS outletName, sf.name AS salesForceName,
        o.business_id AS outletBusinessId, o.no_rs AS outletNoRs,
        ${this.demo ? "NULL" : `(SELECT telegram_user_id FROM (${verifiedLinks}) WHERE sales_force_id = s.sales_force_id)`} AS telegramUserId
        FROM visit_schedules s JOIN outlets o ON o.id = s.outlet_id
        JOIN sales_force sf ON sf.id = s.sales_force_id
        WHERE ${this.demo ? demoSchedulePredicate + " AND" : `(${dedicatedDemoSql} OR (s.demo_only=0 AND o.demo_only=0 AND sf.demo_only=0)) AND`}
          ${guard} AND ${scope} AND (? IS NULL OR s.weekday = ?) AND s.id > ?
          AND instr(lower(coalesce(o.business_id,'') || ' ' || o.name),lower(?)) > 0
        ORDER BY s.id LIMIT 51`,
        values: [
          ...(own
            ? []
            : [
                salesForceId,
                salesForceId,
                telegramUserId,
                telegramUserId,
                code,
                code,
              ]),
          filter.weekday ?? null,
          filter.weekday ?? null,
          filter.after ?? "",
          queryText,
        ],
      },
      {
        sql: `SELECT 1 AS linked WHERE ${guard} AND (? IS NULL OR EXISTS (${target}))`,
        values: [telegramUserId, telegramUserId],
      },
      {
        sql: `SELECT sf.id, (SELECT count(*) FROM sales_force collision WHERE collision.id = sf.id COLLATE NOCASE
          AND (${dedicatedDemoSql} OR collision.demo_only=${this.demo ? 1 : 0})) AS matches
          FROM sales_force sf WHERE ${guard} AND sf.id = ? COLLATE NOCASE
          AND (${dedicatedDemoSql} OR sf.demo_only=${this.demo ? 1 : 0}) AND ${codeScope} LIMIT 2`,
        values: [code],
      },
    ]);
    if (!result.ok) return result;
    const selectedCode = result.data[2]!.results[0] as
      | { matches: number }
      | undefined;
    if (code !== null && (!selectedCode || selectedCode.matches !== 1))
      return {
        ok: false,
        code: result.data[2]!.results.length
          ? "ambiguous"
          : "reference_not_found",
      };
    if (!result.data[1]!.results.length)
      return { ok: false, code: "association_unavailable" };
    const rows = result.data[0]!.results.map((row) =>
      scheduleDetailSchema.parse(row)
    );
    const items = rows.slice(0, 50);
    return {
      ok: true,
      data: { items, next: rows.length > 50 ? items.at(-1)!.id : null },
    };
  }

  // Controlled Admin provisioning for synthetic assignments; no public route.
  async create(
    actor: BotActor,
    input: unknown
  ): Promise<PlanningResult<VisitSchedule>> {
    const parsed = createScheduleSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "invalid" };
    const { salesForceId, outletId, weekday } = parsed.data;
    const references = `EXISTS (SELECT 1 FROM sales_force WHERE id = ? AND (${dedicatedDemoSql} OR demo_only=0)) AND EXISTS (SELECT 1 FROM outlets WHERE id = ? AND (${dedicatedDemoSql} OR demo_only=0))`;
    const batchId = crypto.randomUUID();
    const result = await planningBatch(this.db, actor, "admin", (guard) => [
      {
        sql: `INSERT INTO operational_write_context(id,actor_user_id,actor_role,batch_id) SELECT 1,userId,role,? FROM actor WHERE ${guard} AND ${references}`,
        values: [batchId, salesForceId, outletId],
      },
      {
        sql: `INSERT INTO visit_schedules (id, sales_force_id, outlet_id, weekday)
          SELECT ?, ?, ?, ? WHERE ${guard} AND ${references}
          ON CONFLICT (sales_force_id, outlet_id, weekday) DO NOTHING RETURNING ${fields}`,
        values: [
          crypto.randomUUID(),
          salesForceId,
          outletId,
          weekday,
          salesForceId,
          outletId,
        ],
      },
      {
        sql: `SELECT 1 AS found WHERE ${guard} AND ${references}`,
        values: [salesForceId, outletId],
      },
      {
        sql: `DELETE FROM operational_write_context WHERE batch_id=?`,
        values: [batchId],
      },
    ]);
    if (!result.ok) return result;
    const row = visitScheduleSchema
      .optional()
      .parse(result.data[1]!.results[0]);
    if (row) return { ok: true, data: row };
    return {
      ok: false,
      code: result.data[2]!.results.length
        ? "duplicate"
        : "reference_not_found",
    };
  }
}
