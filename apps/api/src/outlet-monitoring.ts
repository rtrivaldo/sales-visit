import {
  outletDirectoryQuerySchema,
  outletDashboardQuerySchema,
  OUTLET_PAGE_SIZE,
  type OutletDashboard,
  type OutletDirectoryPage,
  type OutletPeriod,
} from "@sales-visit/contracts";
import { sql, SQLiteSyncDialect } from "@sales-visit/db";
import type { Context } from "hono";

import { businessDatabase, dedicatedDemoSql } from "./database-context.ts";
import { demoOutletPredicate, webDemoCatalogScope } from "./demo-data.ts";
import { operationalScope, outletDirectoryScope } from "./read-scope.ts";
import { businessClock } from "./summary.ts";
import type { WebEnv } from "./web-auth.ts";
import { matchesTarget } from "./web-schedule-table.ts";

const dialect = new SQLiteSyncDialect();
const day = 86400000;
const iso = (n: number | null) =>
  n === null ? null : new Date(n + 7 * 3600000).toISOString().split("T")[0]!;
const bool = (v: unknown) => (v == null ? null : v === 1);
export function monitoringPeriod(
  input: { period: string; month?: number; year?: number },
  now = Date.now()
) {
  const clock = businessClock(now),
    y = Number(clock.today.slice(0, 4)),
    m = Number(clock.today.slice(5, 7));
  const year = input.period === "custom" ? input.year! : y,
    month =
      input.period === "custom"
        ? input.month!
        : m - (input.period === "previous" ? 1 : 0);
  const from =
    input.period === "all" ? null : Date.UTC(year, month - 1, 1) - 7 * 3600000;
  const to = from === null ? null : Date.UTC(year, month, 1) - 7 * 3600000;
  const trendFrom = from ?? Date.UTC(y, m - 24, 1) - 7 * 3600000,
    trendTo = to ?? Date.UTC(y, m, 1) - 7 * 3600000;
  const label =
    from === null
      ? "Semua waktu"
      : new Intl.DateTimeFormat("id-ID", {
          timeZone: "Asia/Jakarta",
          month: "long",
          year: "numeric",
        }).format(new Date(from));
  const period: OutletPeriod = {
    label,
    from: iso(from),
    to: iso(to),
    trendLabel:
      from === null ? "24 bulan kalender terakhir (WIB)" : "Per hari (WIB)",
  };
  return { from, to, trendFrom, trendTo, period, clock };
}
function prepared(c: Context<WebEnv>, query: ReturnType<typeof sql>) {
  const compiled = dialect.sqlToQuery(query);
  return businessDatabase(c)
    .prepare(compiled.sql)
    .bind(...compiled.params);
}
// Trusted aliases only. Every operational relation is scoped BEFORE aggregation.
function base(c: Context<WebEnv>, outletId?: string, search = "") {
  const user = c.get("account").id;
  const mode = sql`CASE WHEN EXISTS(SELECT 1 FROM telegram_identities WHERE user_id=${user}) THEN 0 ELSE 1 END`;
  return sql`WITH visible AS (
    SELECT o.* FROM outlets o WHERE ${webDemoCatalogScope(user, demoOutletPredicate("o"))}
    AND ${outletDirectoryScope(user, sql`o.id`)} ${outletId === undefined ? sql`` : sql`AND o.id=${outletId}`}
    ${search ? sql`AND instr(lower(o.name||' '||o.id||' '||coalesce(o.business_id,'')||' '||coalesce(o.no_rs,'')),lower(${search}))>0` : sql``}
    AND EXISTS(SELECT 1 FROM users reader WHERE reader.id=${user} AND reader.status='active' AND (
      reader.role<>'sales_force'
      OR EXISTS(SELECT 1 FROM visit_schedules s WHERE s.outlet_id=o.id AND ${operationalScope(user, sql`s.sales_force_id`)} AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=${mode}))
      OR EXISTS(SELECT 1 FROM visits v WHERE v.outlet_id=o.id AND ${operationalScope(user, sql`v.sales_force_id`)})
      OR EXISTS(SELECT 1 FROM stock_reports r WHERE r.outlet_id=o.id AND ${operationalScope(user, sql`r.reporter_sales_force_id`)})))
  ), owned_visits AS (
    SELECT v.*,sf.name AS reporter FROM visits v JOIN visible o ON o.id=v.outlet_id JOIN sales_force sf ON sf.id=v.sales_force_id
    WHERE ${operationalScope(user, sql`v.sales_force_id`)}
  ), owned_schedules AS (
    SELECT s.*,sf.name AS salesForceName FROM visit_schedules s JOIN visible o ON o.id=s.outlet_id JOIN sales_force sf ON sf.id=s.sales_force_id
    WHERE ${operationalScope(user, sql`s.sales_force_id`)} AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=${mode})
  ), owned_reports AS (
    SELECT r.*,sf.name AS reporter FROM stock_reports r JOIN visible o ON o.id=r.outlet_id JOIN sales_force sf ON sf.id=r.reporter_sales_force_id
    WHERE ${operationalScope(user, sql`r.reporter_sales_force_id`)}
  )`;
}
function range(
  column: ReturnType<typeof sql>,
  from: number | null,
  to: number | null
) {
  return from === null ? sql`1=1` : sql`${column}>=${from} AND ${column}<${to}`;
}
function order(column: string, direction: "asc" | "desc", identifier = false) {
  const key = sql.raw(column),
    dir = sql.raw(direction.toUpperCase());
  const natural = identifier
    ? sql`rtrim(${key},'0123456789') COLLATE NOCASE ${dir},length(ltrim(substr(${key},length(rtrim(${key},'0123456789'))+1),'0')) ${dir},ltrim(substr(${key},length(rtrim(${key},'0123456789'))+1),'0') ${dir},`
    : sql``;
  return sql`CASE WHEN ${key} IS NULL OR ${key}='' THEN 1 ELSE 0 END,${natural}${key} COLLATE NOCASE ${dir},id ASC`;
}
const pageNumber = (requested: number, total: number) =>
  Math.min(requested, Math.max(1, Math.ceil(total / OUTLET_PAGE_SIZE)));
const offset = (page: number) =>
  sql`min(${(page - 1) * OUTLET_PAGE_SIZE},(SELECT max(0,CAST((count(*)-1)/${OUTLET_PAGE_SIZE} AS INTEGER)) FROM filtered)*${OUTLET_PAGE_SIZE})`;
const instant = (v: unknown) =>
  v == null ? null : new Date(Number(v)).toISOString();
function money(v: unknown) {
  return v == null
    ? null
    : Math.abs(Number(v)) <= Number.MAX_SAFE_INTEGER
      ? Number(v)
      : null;
}

export async function outletDirectory(c: Context<WebEnv>) {
  const parsed = outletDirectoryQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
  const q = parsed.data;
  if (c.get("account").role === "sales_force" && q.salesForceId)
    return c.json({ error: "Forbidden" }, 403);
  const period = monitoringPeriod(q);
  const cte = sql`${base(c, undefined, q.q)}, visit_counts AS (
    SELECT outlet_id,count(*) AS totalVisits,max(visited_at) AS latestVisitAt,max(CASE WHEN ${range(sql`visited_at`, period.from, period.to)} THEN 1 ELSE 0 END) AS visitedInPeriod
    FROM owned_visits GROUP BY outlet_id
  ), schedule_counts AS (SELECT outlet_id,count(DISTINCT sales_force_id) AS assignedSalesForceCount FROM owned_schedules GROUP BY outlet_id), enriched AS (
    SELECT o.id,o.name,nullif(o.business_id,'') AS businessId,nullif(o.no_rs,'') AS noRs,coalesce(s.assignedSalesForceCount,0) AS assignedSalesForceCount,
      coalesce(v.totalVisits,0) AS totalVisits,v.latestVisitAt,coalesce(v.visitedInPeriod,0) AS visitedInPeriod
    FROM visible o LEFT JOIN visit_counts v ON v.outlet_id=o.id LEFT JOIN schedule_counts s ON s.outlet_id=o.id
  ), filtered AS (SELECT * FROM enriched e WHERE instr(lower(name||' '||id||' '||coalesce(businessId,'')||' '||coalesce(noRs,'')),lower(${q.q}))>0
    AND (${q.status}='all' OR visitedInPeriod=CASE WHEN ${q.status}='visited' THEN 1 ELSE 0 END)
    AND (${q.scheduled}='all' OR (assignedSalesForceCount>0)=CASE WHEN ${q.scheduled}='yes' THEN 1 ELSE 0 END)
    ${q.salesForceId ? sql`AND (EXISTS(SELECT 1 FROM owned_schedules s WHERE s.outlet_id=e.id AND s.sales_force_id=${q.salesForceId}) OR EXISTS(SELECT 1 FROM owned_visits v WHERE v.outlet_id=e.id AND v.sales_force_id=${q.salesForceId}) OR EXISTS(SELECT 1 FROM owned_reports r WHERE r.outlet_id=e.id AND r.reporter_sales_force_id=${q.salesForceId}))` : sql``})`;
  const [rows, counts] = await businessDatabase(c).batch<
    Record<string, unknown>
  >([
    prepared(
      c,
      sql`${cte} SELECT * FROM filtered ORDER BY ${order(q.sort, q.direction, ["businessId", "noRs"].includes(q.sort))} LIMIT ${OUTLET_PAGE_SIZE} OFFSET ${offset(q.page)}`
    ),
    prepared(c, sql`${cte} SELECT count(*) AS total FROM filtered`),
  ]);
  const total = Number(counts!.results[0]!.total);
  return c.json({
    items: rows!.results.map((r) => ({
      ...r,
      latestVisitAt: instant(r.latestVisitAt),
      visitedInPeriod: !!r.visitedInPeriod,
    })),
    total,
    page: pageNumber(q.page, total),
    pageSize: OUTLET_PAGE_SIZE,
    period: period.period,
  } as OutletDirectoryPage);
}

export async function outletDashboard(c: Context<WebEnv>) {
  const parsed = outletDashboardQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
  const q = parsed.data,
    p = monitoringPeriod(q),
    root = base(c, c.req.param("id")!);
  // The identity query and all tab statements share the same scoped CTE/batch.
  const queries = [
    prepared(
      c,
      sql`${root} SELECT id,name,nullif(business_id,'') AS businessId,nullif(no_rs,'') AS noRs FROM visible`
    ),
  ];
  if (q.tab === "overview") {
    queries.push(
      prepared(
        c,
        sql`${root} SELECT count(*) AS totalVisits,sum(total_purchase*1.0) AS totalPurchase,avg(total_purchase*1.0) AS averagePurchase,count(total_purchase) AS knownPurchases,count(*)-count(total_purchase) AS missingPurchases FROM owned_visits WHERE ${range(sql`visited_at`, p.from, p.to)}`
      ),
      prepared(
        c,
        sql`${root} SELECT id,visited_at,reporter,digipos_balance,is_cvm_active,is_voice_active,is_digital_active FROM owned_visits ORDER BY visited_at DESC,id ASC LIMIT 1`
      ),
      prepared(
        c,
        sql`${root} SELECT count(*) AS total FROM owned_reports WHERE ${range(sql`reported_at`, p.from, p.to)}`
      ),
      prepared(
        c,
        sql`${root} SELECT count(DISTINCT sales_force_id) AS total,group_concat(DISTINCT weekday) AS weekdays FROM owned_schedules`
      ),
      prepared(
        c,
        sql`${root} SELECT strftime(${q.period === "all" ? "%Y-%m" : "%Y-%m-%d"},visited_at/1000,'unixepoch','+7 hours') AS bucket,
        sum(total_purchase*1.0) AS total,count(*) AS reports,count(total_purchase) AS known FROM owned_visits
        WHERE visited_at>=${p.trendFrom} AND visited_at<${p.trendTo} GROUP BY bucket ORDER BY bucket LIMIT 31`
      )
    );
  }
  let scheduleCte: ReturnType<typeof sql> | undefined;
  if (q.tab === "schedules") {
    scheduleCte = sql`${root}, targets AS (SELECT id,sales_force_id AS salesForceId,outlet_id AS outletId,salesForceName,weekday,${p.clock.start}+(weekday-${p.clock.weekday})*86400000 AS dayStart FROM owned_schedules),
      matches AS (SELECT t.id,v.id AS visitId,row_number() OVER(PARTITION BY t.id ORDER BY v.visited_at DESC,v.id ASC) AS position FROM targets t JOIN owned_visits v ON ${sql.raw(matchesTarget)}),
      filtered AS (SELECT t.*,m.visitId AS completedVisitId,(m.visitId IS NOT NULL) AS status FROM targets t LEFT JOIN matches m ON m.id=t.id AND m.position=1)`;
    queries.push(
      prepared(
        c,
        sql`${scheduleCte} SELECT * FROM filtered ORDER BY ${order(q.scheduleSort, q.scheduleDirection, q.scheduleSort === "salesForceId")} LIMIT ${OUTLET_PAGE_SIZE} OFFSET ${offset(q.schedulePage)}`
      ),
      prepared(c, sql`${scheduleCte} SELECT count(*) AS total FROM filtered`),
      prepared(
        c,
        sql`${root} SELECT weekday,count(*) AS total FROM owned_schedules GROUP BY weekday`
      )
    );
  }
  if (q.tab === "stock") {
    const from = q.reportFrom
        ? Date.parse(`${q.reportFrom}T00:00:00+07:00`)
        : null,
      to = q.reportTo ? Date.parse(`${q.reportTo}T00:00:00+07:00`) + day : null;
    const filtered = sql`${root}, filtered AS (SELECT * FROM owned_reports WHERE ${from === null ? sql`1=1` : sql`reported_at>=${from}`} AND ${to === null ? sql`1=1` : sql`reported_at<${to}`}
      ${q.reportMember ? sql`AND reporter_sales_force_id=${q.reportMember}` : sql``}
      AND (${q.reportLinked}='all' OR (visit_id IS NOT NULL)=CASE WHEN ${q.reportLinked}='linked' THEN 1 ELSE 0 END))`;
    queries.push(
      prepared(
        c,
        sql`${filtered}, paged AS (SELECT * FROM filtered ORDER BY reported_at DESC,id ASC LIMIT ${OUTLET_PAGE_SIZE} OFFSET ${offset(q.reportPage)}),
      counts AS (SELECT i.stock_report_id,count(DISTINCT i.product_id) AS n FROM stock_report_items i JOIN paged r ON r.id=i.stock_report_id GROUP BY i.stock_report_id)
      SELECT r.id,r.reported_at,r.reporter,r.submission_channel,(r.visit_id IS NOT NULL) AS hasVisit,
        CASE WHEN EXISTS(SELECT 1 FROM owned_visits v WHERE v.id=r.visit_id) THEN r.visit_id ELSE NULL END AS visitId,coalesce(counts.n,0) AS productCount
      FROM paged r LEFT JOIN counts ON counts.stock_report_id=r.id ORDER BY r.reported_at DESC,r.id ASC`
      ),
      prepared(c, sql`${filtered} SELECT count(*) AS total FROM filtered`)
    );
  }
  const results =
      await businessDatabase(c).batch<Record<string, unknown>>(queries),
    identity = results[0]!.results[0];
  if (!identity) return c.json({ error: "Outlet not found" }, 404);
  const response: OutletDashboard = {
    outlet: identity as unknown as OutletDashboard["outlet"],
    tab: q.tab,
    period: p.period,
  };
  if (q.tab === "overview") {
    const totals = results[1]!.results[0]!,
      latest = results[2]!.results[0],
      schedules = results[4]!.results[0]!;
    response.overview = {
      totalVisits: Number(totals.totalVisits),
      totalPurchase: money(totals.totalPurchase),
      averagePurchase:
        money(totals.totalPurchase) === null
          ? null
          : money(totals.averagePurchase),
      knownPurchases: Number(totals.knownPurchases),
      missingPurchases: Number(totals.missingPurchases),
      purchaseOverflow:
        totals.totalPurchase != null && money(totals.totalPurchase) === null,
      stockReports: Number(results[3]!.results[0]!.total),
      assignedSalesForceCount: Number(schedules.total),
      weekdays: String(schedules.weekdays ?? "")
        .split(",")
        .filter(Boolean)
        .map(Number)
        .toSorted((a, b) => a - b),
      latest: latest
        ? {
            id: String(latest.id),
            visitedAt: instant(latest.visited_at)!,
            reporter: String(latest.reporter),
            digiposBalance:
              latest.digipos_balance == null
                ? null
                : Number(latest.digipos_balance),
            cvm: bool(latest.is_cvm_active),
            voice: bool(latest.is_voice_active),
            digital: bool(latest.is_digital_active),
          }
        : null,
      trend: results[5]!.results.map((r) => ({
        bucket: String(r.bucket),
        total: money(r.total),
        reports: Number(r.reports),
        known: Number(r.known),
        overflow: r.total != null && money(r.total) === null,
      })),
    };
  }
  if (q.tab === "schedules") {
    const total = Number(results[2]!.results[0]!.total);
    response.schedules = {
      items: results[1]!.results.map((r) => ({
        id: String(r.id),
        salesForceId: String(r.salesForceId),
        salesForceName: String(r.salesForceName),
        weekday: Number(r.weekday),
        applicableDate: new Date(Number(r.dayStart) + 7 * 3600000)
          .toISOString()
          .slice(0, 10),
        completedVisitId:
          r.completedVisitId == null ? null : String(r.completedVisitId),
      })),
      total,
      page: pageNumber(q.schedulePage, total),
      days: results[3]!.results.map((r) => ({
        weekday: Number(r.weekday),
        total: Number(r.total),
      })),
    };
  }
  if (q.tab === "stock") {
    const total = Number(results[2]!.results[0]!.total);
    response.reports = {
      items: results[1]!.results.map((r) => ({
        id: String(r.id),
        reportedAt: instant(r.reported_at)!,
        reporter: String(r.reporter),
        productCount: Number(r.productCount),
        submissionChannel: r.submission_channel as "web" | "telegram",
        hasVisit: !!r.hasVisit,
        visitId: r.visitId == null ? null : String(r.visitId),
      })),
      total,
      page: pageNumber(q.reportPage, total),
    };
  }
  return c.json(response);
}
