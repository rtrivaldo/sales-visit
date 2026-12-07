import {
  outletDirectoryQuerySchema,
  outletDashboardQuerySchema,
  scheduleTableQuerySchema,
  visitListSortSchema,
} from "@sales-visit/contracts";
import { createDb, sql, visits } from "@sales-visit/db";
import type { Context } from "hono";

import { businessDatabase, dedicatedDemoSql } from "./database-context.ts";
import { operationalScope } from "./read-scope.ts";
import { toStockReport, toVisit } from "./records.ts";
import type { WebEnv } from "./web-auth.ts";

export function validReadQuery(c: Context<WebEnv>) {
  if (c.req.url.length > 16384) return false;
  const query = c.req.query();
  const path = c.req.path;
  if (
    (path === "/outlets" && query.view === "directory") ||
    (/^\/outlets\/[^/]+$/.test(path) && query.view === "monitoring")
  ) {
    const schema =
      query.view === "directory"
        ? outletDirectoryQuerySchema
        : outletDashboardQuerySchema;
    const allowed = ["view", ...Object.keys(schema.shape)];
    return (
      !Object.keys(query).some(
        (key) => !allowed.includes(key) || (c.req.queries(key)?.length ?? 0) > 1
      ) && schema.safeParse(query).success
    );
  }
  if (path === "/schedules" && query.view === "table") {
    const allowed = ["view", ...Object.keys(scheduleTableQuerySchema.shape)];
    return (
      !Object.keys(query).some(
        (key) => !allowed.includes(key) || (c.req.queries(key)?.length ?? 0) > 1
      ) && scheduleTableQuerySchema.safeParse(query).success
    );
  }
  const paging = ["view", "limit", "offset"];
  const allowed =
    path === "/visits" || path === "/visits/export.xlsx"
      ? [
          ...paging,
          ...(path === "/visits" ? ["sort", "direction"] : []),
          "salesForceId",
          "outletId",
          "channel",
          "stock",
          "date",
          "dateFrom",
          "dateTo",
          "q",
          "reportingWeek",
          "reportingMonth",
          "reportingYear",
        ]
      : path === "/schedules"
        ? ["weekday", "salesForceId", "after", "q"]
        : path === "/stock-reports"
          ? [
              ...paging,
              "salesForceId",
              "reporterSalesForceId",
              "outletId",
              "visitId",
              "unlinked",
            ]
          : ["/sales-force", "/outlets", "/products"].includes(path)
            ? [
                ...paging,
                ...(query.view === "page"
                  ? ["q", ...(path === "/outlets" ? ["assigned"] : [])]
                  : []),
              ]
            : path === "/visits/outlet-options"
              ? ["after"]
              : path.startsWith("/visits/")
                ? ["include", "stockPage"]
                : [];
  if (path === "/visits" && !visitListSortSchema.safeParse(query).success)
    return false;
  if (
    query.unlinked !== undefined &&
    (query.unlinked !== "true" || query.visitId)
  )
    return false;
  if (query.assigned !== undefined && query.assigned !== "own") return false;
  for (const [key, max] of [
    ["reportingWeek", 4],
    ["reportingMonth", 12],
    ["reportingYear", 9999],
  ] as const) {
    const value = query[key];
    if (
      value !== undefined &&
      (!/^\d{1,4}$/.test(value) || Number(value) < 1 || Number(value) > max)
    )
      return false;
  }
  if (query.stockPage !== undefined && query.stockPage !== "first")
    return false;
  if (query.include !== undefined && query.include !== "references")
    return false;
  if (Object.keys(query).some((key) => !allowed.includes(key))) return false;
  if (Object.keys(query).some((key) => (c.req.queries(key)?.length ?? 0) > 1))
    return false;
  for (const key of [
    "salesForceId",
    "reporterSalesForceId",
    "outletId",
    "visitId",
    "q",
  ]) {
    const value = query[key];
    if (
      value !== undefined &&
      (!value.length ||
        (key === "q" &&
          (!value.trim() ||
            value.length > 200 ||
            [...value].some((char) => char.charCodeAt(0) < 32))))
    )
      return false;
  }
  if (query.view !== undefined && query.view !== "page") return false;
  if (
    query.channel !== undefined &&
    !["web", "telegram"].includes(query.channel)
  )
    return false;
  if (query.stock !== undefined && !["with", "without"].includes(query.stock))
    return false;
  for (const date of [query.date, query.dateFrom, query.dateTo]) {
    if (date === undefined) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const timestamp = Date.parse(`${date}T00:00:00Z`);
    if (
      !Number.isFinite(timestamp) ||
      new Date(timestamp).toISOString().slice(0, 10) !== date
    )
      return false;
  }
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo)
    return false;
  return true;
}

export function visitQueryScope(
  user: string,
  q: Record<string, string | undefined>
) {
  // Raw subquery identifiers prevent Drizzle's relational alias remapper from
  // rewriting reporter columns as Visit columns. Never interpolate user SQL.
  const reportScope = sql`report_scope.visit_id = ${visits.id} and ${operationalScope(user, sql`report_scope.reporter_sales_force_id`)}`;
  const hasReports = sql`exists (select 1 from stock_reports report_scope where ${reportScope})`;
  const conditions = [
    operationalScope(user, visits.salesForceId),
    sql`EXISTS(SELECT 1 FROM outlets boundary_outlet WHERE boundary_outlet.id=${visits.outletId}
      AND (${sql.raw(dedicatedDemoSql)} OR boundary_outlet.demo_only=CASE WHEN EXISTS(SELECT 1 FROM telegram_identities boundary_identity WHERE boundary_identity.user_id=${user}) THEN 0 ELSE 1 END))`,
  ];
  for (const key of [
    "reportingWeek",
    "reportingMonth",
    "reportingYear",
  ] as const) {
    if (q[key]) conditions.push(sql`${visits[key]} = ${Number(q[key])}`);
  }
  if (q.salesForceId)
    conditions.push(sql`${visits.salesForceId} = ${q.salesForceId}`);
  if (q.outletId) conditions.push(sql`${visits.outletId} = ${q.outletId}`);
  if (q.channel)
    conditions.push(sql`${visits.submissionChannel} = ${q.channel}`);
  if (q.stock)
    conditions.push(q.stock === "with" ? hasReports : sql`not ${hasReports}`);
  if (q.date) {
    const start = Date.parse(`${q.date}T00:00:00+07:00`);
    conditions.push(
      sql`${visits.visitedAt} >= ${start} and ${visits.visitedAt} < ${start + 86400000}`
    );
  }
  if (q.dateFrom)
    conditions.push(
      sql`${visits.visitedAt} >= ${Date.parse(`${q.dateFrom}T00:00:00+07:00`)}`
    );
  if (q.dateTo)
    conditions.push(
      sql`${visits.visitedAt} < ${Date.parse(`${q.dateTo}T00:00:00+07:00`) + 86400000}`
    );
  // instr treats %, _ and backslashes as literal text, not LIKE patterns.
  if (q.q)
    conditions.push(
      sql`instr(lower(${visits.id} || ' ' || coalesce(${visits.notes}, '') || ' ' || coalesce((select business_id from outlets where id = ${visits.outletId}), '') || ' ' || coalesce((select name from outlets where id = ${visits.outletId}), '') || ' ' || coalesce((select name from sales_force where id = ${visits.salesForceId}), '')), lower(${q.q.trim()})) > 0`
    );
  const where = sql.join(conditions, sql` and `);
  return { where, reportScope };
}

export async function listVisits(c: Context<WebEnv>) {
  const db = createDb(businessDatabase(c));
  const q = c.req.query();
  const { where, reportScope } = visitQueryScope(c.get("account").id, q);
  const sorting = visitListSortSchema.parse(q);
  // Reuse the exact authorized aggregation displayed in each row. No per-row
  // HTTP requests and no unscoped count can influence filtering or ordering.
  const reportCount = sql<number>`(select count(*) from stock_reports report_scope where ${reportScope})`;
  const rowsQuery = db.query.visits.findMany({
    where,
    limit: Number(q.limit ?? 100),
    offset: Number(q.offset ?? 0),
    orderBy: (t, { desc, asc }) => {
      const order = sorting.direction === "asc" ? asc : desc;
      // Count is non-null and already selected by extras. Order that scoped
      // aggregate directly instead of repeating the correlated expression.
      if (sorting.sort === "stockReportCount")
        return [order(sql.identifier("stock_report_count")), asc(t.id)];
      const keys = {
        outletName: [
          sql`(select sort_outlet.name from outlets sort_outlet where sort_outlet.id=${t.outletId}) COLLATE NOCASE`,
        ],
        salesForceName: [
          sql`(select sort_sf.name from sales_force sort_sf where sort_sf.id=${t.salesForceId}) COLLATE NOCASE`,
        ],
        visitedAt: [t.visitedAt],
        digiposBalance: [t.digiposBalance],
        reportingPeriod: [t.reportingYear, t.reportingMonth, t.reportingWeek],
        totalPurchase: [t.totalPurchase],
        submissionChannel: [
          sql`case when ${t.submissionChannel}='web' then 'Dashboard Web' else 'Telegram Bot' end`,
        ],
      }[sorting.sort];
      const missing = sql.join(
        keys.map((key) => sql`${key} is null`),
        sql` or `
      );
      return [
        asc(sql`case when ${missing} then 1 else 0 end`),
        ...keys.map((key) => order(key)),
        asc(t.id),
      ];
    },
    with: {
      outlet: { columns: { id: true, name: true, businessId: true } },
      salesForce: { columns: { id: true, name: true } },
    },
    extras: {
      stockReportCount: reportCount.as("stock_report_count"),
    },
  });
  if (q.view !== "page") return c.json((await rowsQuery).map(toVisit));
  const [rows, totals] = await db.batch([
    rowsQuery,
    db
      .select({ total: sql<number>`count(*)` })
      .from(visits)
      .where(where),
  ]);
  return c.json({
    items: rows.map((row) => ({
      ...toVisit(row),
      outlet: row.outlet,
      member: row.salesForce,
      stockReportCount: row.stockReportCount,
    })),
    total: totals[0]!.total,
  });
}

export async function visitDetail(c: Context<WebEnv>) {
  const row = await createDb(businessDatabase(c)).query.visits.findFirst({
    where: (t, { eq, and }) =>
      and(
        eq(t.id, c.req.param("id")!),
        operationalScope(c.get("account").id, t.salesForceId)
      ),
    with: {
      outlet: { columns: { id: true, name: true, businessId: true } },
      salesForce: { columns: { id: true, name: true } },
      stockReports: {
        limit: c.req.query("stockPage") === "first" ? 100 : undefined,
        where: (t) =>
          operationalScope(c.get("account").id, t.reporterSalesForceId),
        orderBy: (t, { desc, asc }) => [desc(t.reportedAt), asc(t.id)],
        with: {
          items: {
            orderBy: (t, { asc }) => [asc(t.productId)],
            with: { product: { columns: { id: true, name: true } } },
          },
          reporterSalesForce: { columns: { id: true, name: true } },
        },
      },
    },
  });
  if (!row) return c.json({ error: "Visit not found" }, 404);
  if (c.req.query("include") !== "references")
    return c.json({
      ...toVisit(row),
      stockReports: row.stockReports.map(toStockReport),
    });
  return c.json({
    ...toVisit(row),
    outlet: row.outlet,
    member: row.salesForce,
    stockReports: row.stockReports.map((report) => ({
      ...toStockReport(report),
      reporter: report.reporterSalesForce,
      items: report.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        product: item.product,
      })),
    })),
  });
}
