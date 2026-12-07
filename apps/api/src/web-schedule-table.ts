import {
  scheduleDetailSchema,
  scheduleTableQuerySchema,
  SCHEDULE_PAGE_SIZE,
  type ScheduleMonitoringSummary,
  type ScheduleDaySummary,
  type ScheduleSort,
  type ScheduleTablePage,
} from "@sales-visit/contracts";
import type { Context } from "hono";

import { businessDatabase, dedicatedDemoSql } from "./database-context.ts";
import { demoSchedulePredicate } from "./demo-data.ts";
import { webPlanningBatch } from "./planning-access.ts";
import { businessClock } from "./summary.ts";
import type { WebEnv } from "./web-auth.ts";

// One date/owner predicate for row completion and weekly aggregation.
export const matchesTarget = `v.sales_force_id=t.salesForceId AND v.outlet_id=t.outletId
  AND v.visited_at>=t.dayStart AND v.visited_at<t.dayStart+86400000`;

const columns: Record<ScheduleSort, string> = {
  salesForceName: "salesForceName",
  salesForceId: "salesForceId",
  outletName: "outletName",
  outletId: "outletId",
  outletBusinessId: "outletBusinessId",
  outletNoRs: "outletNoRs",
  weekday: "weekday",
  status: "(completedVisitId IS NOT NULL)",
};
function orderBy(sort: ScheduleSort, direction: "asc" | "desc") {
  // Only trusted expressions and enum-selected keywords enter ORDER BY.
  const column = columns[sort],
    dir = direction === "desc" ? "DESC" : "ASC";
  const identifiers = [
    "salesForceId",
    "outletId",
    "outletBusinessId",
    "outletNoRs",
  ];
  const key = identifiers.includes(sort)
    ? // Compare trailing digit runs without numeric casts: arbitrary precision,
      // natural SF2 < SF10, and no loss of identifier strings or leading zeros.
      `rtrim(${column},'0123456789') COLLATE NOCASE ${dir}, length(ltrim(substr(${column},length(rtrim(${column},'0123456789'))+1),'0')) ${dir}, ltrim(substr(${column},length(rtrim(${column},'0123456789'))+1),'0') COLLATE NOCASE ${dir}, ${column} COLLATE NOCASE ${dir}`
    : `${column} COLLATE NOCASE ${dir}`;
  return `CASE WHEN ${column} IS NULL OR ${column} = '' THEN 1 ELSE 0 END ASC, ${key}, id ASC`;
}

// Opt-in Web table adapter. The existing cursor endpoint and Bot queries are
// unchanged. Permission, rows, totals and personal day counts share one batch.
export async function webScheduleTable(c: Context<WebEnv>) {
  const account = c.get("account"),
    own = account.role === "sales_force";
  if (own && c.req.query("salesForceId") !== undefined)
    return c.json({ error: "Forbidden" }, 403);
  const parsed = scheduleTableQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
  const query = parsed.data,
    clock = businessClock();
  const day =
    query.weekday === "today"
      ? clock.weekday
      : query.weekday === "all"
        ? null
        : Number(query.weekday);
  const scope = own
    ? "sf.id = (SELECT salesForceId FROM actor)"
    : `(EXISTS (SELECT 1 FROM actor WHERE role IN ('owner','admin')) OR EXISTS (SELECT 1 FROM sales_force_supervisors a JOIN actor ON actor.userId=a.supervisor_user_id WHERE actor.role='supervisor' AND a.sales_force_id=sf.id))`;
  const realm = account.demo
    ? demoSchedulePredicate
    : `(${dedicatedDemoSql} OR (s.demo_only=0 AND o.demo_only=0 AND sf.demo_only=0))`;
  const values = [
    clock.start,
    clock.weekday,
    query.salesForceId ?? null,
    query.salesForceId ?? null,
    query.q,
    day,
    day,
    query.status,
    query.status,
  ];
  const result = await webPlanningBatch(
    businessDatabase(c),
    account.id,
    own ? "own" : "monitoring",
    (guard) => {
      // Catalog scope includes assigned SF with no schedules. Schedule scope
      // additionally retains the existing Outlet/schedule provenance boundary.
      const authorized = `, authorized_sf AS (
        SELECT sf.id,sf.name,sf.demo_only FROM sales_force sf
        WHERE ${guard} AND ${scope}
          AND (${dedicatedDemoSql} OR sf.demo_only=${account.demo ? 1 : 0})
      ), authorized_schedules AS (
      SELECT s.id,s.sales_force_id AS salesForceId,s.outlet_id AS outletId,s.weekday,s.created_at AS createdAt,s.updated_at AS updatedAt,
      o.name AS outletName,o.business_id AS outletBusinessId,o.no_rs AS outletNoRs,sf.name AS salesForceName,NULL AS telegramUserId,
      (?+(s.weekday-?)*86400000) AS dayStart
      FROM visit_schedules s JOIN outlets o ON o.id=s.outlet_id JOIN authorized_sf sf ON sf.id=s.sales_force_id
      WHERE ${realm}
    )`;
      const cte = `${authorized}, scoped AS (
      SELECT * FROM authorized_schedules WHERE (? IS NULL OR salesForceId=?)
      AND instr(lower(salesForceName || ' ' || salesForceId || ' ' || outletName || ' ' || outletId || ' ' || coalesce(outletBusinessId,'') || ' ' || coalesce(outletNoRs,'')),lower(?))>0
    ), targets AS (
      SELECT DISTINCT salesForceId,outletId,dayStart FROM scoped
    ), completions AS (
      SELECT t.salesForceId,t.outletId,t.dayStart,v.id AS visitId,
        row_number() OVER (PARTITION BY t.salesForceId,t.outletId,t.dayStart ORDER BY v.visited_at DESC,v.id ASC) AS position
      FROM targets t JOIN visits v ON ${matchesTarget}
    ), dated AS (
      SELECT s.*,c.visitId AS completedVisitId FROM scoped s LEFT JOIN completions c
        ON c.salesForceId=s.salesForceId AND c.outletId=s.outletId AND c.dayStart=s.dayStart AND c.position=1
    ), filtered AS (SELECT * FROM dated WHERE (? IS NULL OR weekday=?) AND (?='all' OR (?='completed')=(completedVisitId IS NOT NULL)))`;
      return [
        {
          sql: `${cte} SELECT * FROM filtered ORDER BY ${orderBy(query.sort, query.direction)} LIMIT ? OFFSET min(?,(SELECT max(0,CAST((count(*)-1)/? AS INTEGER)) FROM filtered)*?)`,
          values: [
            ...values,
            SCHEDULE_PAGE_SIZE,
            (query.page - 1) * SCHEDULE_PAGE_SIZE,
            SCHEDULE_PAGE_SIZE,
            SCHEDULE_PAGE_SIZE,
          ],
        },
        { sql: `${cte} SELECT count(*) AS total FROM filtered`, values },
        ...(own
          ? [
              {
                sql: `${cte} SELECT weekday,count(DISTINCT outletId) AS total,count(DISTINCT CASE WHEN completedVisitId IS NOT NULL THEN outletId END) AS completed FROM dated GROUP BY weekday`,
                values,
              },
            ]
          : [
              {
                // EXISTS stops at one matching Visit and uses existing indexed
                // owner/date lookups; no window ranking or schedule download.
                sql: `${authorized}, monitoring AS (
                SELECT count(*) AS totalSchedules,count(DISTINCT outletId) AS totalOutlets,
                  coalesce(sum(EXISTS(SELECT 1 FROM visits v WHERE ${matchesTarget})),0) AS completedSchedules
                FROM authorized_schedules t
              ) SELECT (SELECT count(*) FROM authorized_sf) AS totalSalesForce,
                totalOutlets,totalSchedules,completedSchedules,
                totalSchedules-completedSchedules AS pendingSchedules FROM monitoring`,
                values: [clock.start, clock.weekday],
              },
            ]),
      ];
    }
  );
  if (!result.ok)
    return c.json(
      { error: "Schedule unavailable" },
      result.code === "forbidden" ? 403 : 503
    );
  const total = Number((result.data[1]!.results[0] as { total: number }).total);
  const page = Math.min(
    query.page,
    Math.max(1, Math.ceil(total / SCHEDULE_PAGE_SIZE))
  );
  const data: ScheduleTablePage = {
    ...(!own
      ? {
          summary: result.data[2]!
            .results[0] as unknown as ScheduleMonitoringSummary,
        }
      : {}),
    today: clock.today,
    weekday: clock.weekday,
    next: null,
    total,
    page,
    pageSize: SCHEDULE_PAGE_SIZE,
    days: own
      ? (result.data[2]!.results as unknown as ScheduleDaySummary[])
      : [],
    items: (result.data[0]!.results as Record<string, unknown>[]).map(
      (row) => ({
        ...scheduleDetailSchema.parse(row),
        applicableDate: new Date(Number(row.dayStart) + 7 * 3600000)
          .toISOString()
          .slice(0, 10),
        completedVisitId:
          typeof row.completedVisitId === "string"
            ? row.completedVisitId
            : null,
        completedToday: row.weekday === clock.weekday && !!row.completedVisitId,
      })
    ),
  };
  return c.json(data);
}
