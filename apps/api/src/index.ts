import { reportTelegramFailure } from "@sales-visit/contracts";
import { createDb, sql, stockReports } from "@sales-visit/db";
import { Hono, type Context } from "hono";

const page = (c: Context<WebEnv>) => ({
  limit: Number(c.req.query("limit") ?? 100),
  offset: Number(c.req.query("offset") ?? 0),
});
import type { JWTVerifyGetKey } from "jose";

import { adminUserRoutes } from "./admin-users.ts";
import { catalogPage, outletDetail } from "./catalog-reads.ts";
import { dashboardOverview } from "./dashboard.ts";
import { businessDatabase, DatabaseUnavailable } from "./database-context.ts";
import { demoWriteEnabled } from "./demo-auth.ts";
import { demoOutletPredicate, webDemoCatalogScope } from "./demo-data.ts";
import {
  scheduleManagementRoutes,
  productManagementRoutes,
} from "./operational-management.ts";
import {
  createVisit,
  createStockReport,
  OperationError,
  type TrustedIdentity,
} from "./operations.ts";
import { outletManagementRoutes } from "./outlet-management.ts";
import { outletDirectory } from "./outlet-monitoring.ts";
import { operationalScope, outletDirectoryScope } from "./read-scope.ts";
import { toStockReport } from "./records.ts";
import { salesForceManagementRoutes } from "./sales-force-management.ts";
import { operationalSummary } from "./summary.ts";
import { supervisorAssignmentRoutes } from "./supervisor-assignments.ts";
import { userImportRoutes } from "./user-import.ts";
import { exportVisits } from "./visit-export.ts";
import { visitOutletOptions } from "./visit-outlet-options.ts";
import { listVisits, validReadQuery, visitDetail } from "./visit-reads.ts";
import {
  authRoutes,
  authenticateWeb,
  hashToken,
  type WebEnv,
} from "./web-auth.ts";
import { webSchedules } from "./web-schedules.ts";

// Tests may inject an identity resolver in-process. Deployed Visit writes resolve
// live Bearer sessions; never accept attribution from request JSON or headers.
// The independent Stock Report authentication boundary remains unchanged.
export function createApp(
  resolveIdentity: (
    request: Request,
    env: ApiBindings
  ) => Promise<TrustedIdentity | undefined> = async () => undefined,
  telegramKeys?: JWTVerifyGetKey
) {
  const app = new Hono<WebEnv>();
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("Origin");
    const allowed = (c.env.WEB_ORIGINS ?? "").split(",").filter(Boolean);
    if (origin) {
      c.header("Vary", "Origin");
      if (!allowed.includes(origin))
        return c.json({ error: "Origin denied" }, 403);
      c.header("Access-Control-Allow-Origin", origin);
      c.header("Access-Control-Allow-Credentials", "true");
      if (c.req.method === "OPTIONS") {
        const method = c.req.header("Access-Control-Request-Method");
        const management =
          /^\/(schedule-management|admin\/products)(\/|$)/.test(c.req.path);
        const methods = [
          "GET",
          "POST",
          "PUT",
          ...(management ? ["PATCH"] : []),
          ...(c.req.path.startsWith("/schedule-management/") ||
          c.req.path === "/schedule-management"
            ? ["DELETE"]
            : []),
        ];
        const headers = (c.req.header("Access-Control-Request-Headers") ?? "")
          .toLowerCase()
          .split(",")
          .map((h) => h.trim())
          .filter(Boolean);
        if (
          !method ||
          !methods.includes(method) ||
          headers.some(
            (h) =>
              !["authorization", "content-type", "idempotency-key"].includes(h)
          )
        )
          return c.json({ error: "Invalid preflight" }, 403);
        c.header("Access-Control-Allow-Methods", methods.join(", "));
        c.header(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, Idempotency-Key"
        );
        return c.body(null, 204);
      }
    }
    await next();
  });
  app.route("/auth", authRoutes(telegramKeys));
  app.route("/admin/user-import", userImportRoutes());
  app.route("/admin/users", adminUserRoutes());
  app.route("/admin/sales-force", salesForceManagementRoutes());
  app.route("/admin/outlets", outletManagementRoutes());
  app.route("/admin/products", productManagementRoutes());
  app.route("/schedule-management", scheduleManagementRoutes());
  // Dedicated routes authenticate themselves, including PUT requests.
  app.route("/", supervisorAssignmentRoutes());

  for (const [path, operation] of [
    ["/visits", createVisit],
    ["/stock-reports", createStockReport],
  ] as const) {
    app.post(path, async (c) => {
      try {
        let identity = await resolveIdentity(c.req.raw, c.env);
        // Injectable resolver is an in-process test seam, never request input.
        const injected = !!identity;
        if (!identity) {
          const account = await authenticateWeb(c);
          if (!account) return c.json({ error: "Unauthorized" }, 401);
          if (
            account.role !== "sales_force" ||
            !account.salesForceId ||
            (account.demo && !demoWriteEnabled(c.env))
          )
            return c.json({ error: "Forbidden" }, 403);
          const sessionHash = await hashToken(
            c.req.header("Authorization")!.slice(7)
          );
          const sessionId = await hashToken(`demo-audit:${sessionHash}`);
          identity = {
            salesForceId: account.salesForceId,
            submissionChannel: "web",
            sessionHash,
            ...(account.demo
              ? {
                  demo: {
                    userId: account.id,
                    actorId: `browser:${sessionId}`,
                    sessionId,
                    environment: c.env.APP_ENV!,
                  },
                }
              : {}),
          };
        }
        if (!identity) return c.json({ error: "Unauthorized" }, 401);
        let input: unknown;
        try {
          input = await c.req.json();
        } catch {
          return c.json({ error: "Invalid request" }, 400);
        }
        const result = await operation(
          createDb(injected ? c.env.DB : businessDatabase(c)),
          identity,
          c.req.header("Idempotency-Key"),
          input
        );
        return c.json(result.data, result.replayed ? 200 : 201);
      } catch (error) {
        if (error instanceof DatabaseUnavailable)
          return c.json({ error: "Database demo tidak tersedia." }, 503);
        if (error instanceof OperationError)
          return c.json({ error: error.message }, error.status);
        return c.json({ error: "Internal server error" }, 500);
      }
    });
  }

  // Liveness only: database readiness is exercised by the read endpoints.
  app.get("/health", (c) => c.json({ status: "ok" }));

  app.use("*", async (c, next) => {
    if (
      !["GET", "HEAD"].includes(c.req.method) ||
      !/^\/(dashboard|sales-force|outlets|products|visits|stock-reports|schedules)(\/|$)/.test(
        c.req.path
      )
    )
      return next();
    const account = await authenticateWeb(c);
    if (!account) return c.json({ error: "Unauthorized" }, 401);
    c.set("account", account);
    if (
      account.role === "sales_force" &&
      (c.req.path === "/sales-force" ||
        ["salesForceId", "reporterSalesForceId"].some((key) =>
          c.req.queries(key)?.some((value) => value !== account.salesForceId)
        ))
    )
      return c.json({ error: "Forbidden" }, 403);
    for (const [key, max] of [
      ["limit", 100],
      ["offset", 100000],
    ] as const) {
      const value = c.req.query(key);
      if (
        value !== undefined &&
        (!/^\d{1,6}$/.test(value) ||
          Number(value) > max ||
          (key === "limit" && Number(value) < 1))
      )
        return c.json({ error: "Invalid request" }, 400);
    }
    if (!validReadQuery(c)) return c.json({ error: "Invalid request" }, 400);
    await next();
  });
  app.get("/dashboard/overview", dashboardOverview);
  app.get("/dashboard/summary", operationalSummary);
  app.get("/sales-force", async (c) => {
    if (c.req.query("view") === "page") return catalogPage(c, "salesForce");
    const rows = await createDb(businessDatabase(c)).query.salesForce.findMany({
      ...page(c),
      columns: { id: true, name: true },
      where: (table) =>
        sql`${operationalScope(c.get("account").id, table.id)} and ${webDemoCatalogScope(c.get("account").id, "salesForce.demo_only = 1")}`,
      orderBy: (table, { asc }) => [asc(table.id)],
    });
    return c.json(rows);
  });

  app.get("/sales-force/:id", async (c) => {
    const row = await createDb(businessDatabase(c)).query.salesForce.findFirst({
      columns: { id: true, name: true },
      where: (table, { and, eq }) =>
        and(
          eq(table.id, c.req.param("id")!),
          operationalScope(c.get("account").id, table.id),
          webDemoCatalogScope(c.get("account").id, "salesForce.demo_only = 1")
        ),
    });
    return row ? c.json(row) : c.json({ error: "Not found" }, 404);
  });

  app.get("/outlets", async (c) => {
    if (c.req.query("view") === "directory") return outletDirectory(c);
    if (c.req.query("view") === "page") return catalogPage(c, "outlets");
    const rows = await createDb(businessDatabase(c)).query.outlets.findMany({
      ...page(c),
      columns: { id: true, name: true },
      where: (table) =>
        sql`${webDemoCatalogScope(c.get("account").id, demoOutletPredicate())} and ${outletDirectoryScope(c.get("account").id, table.id)}`,
      orderBy: (table, { asc }) => [asc(table.id)],
    });
    return c.json(rows);
  });

  app.get("/schedules", webSchedules);
  app.get("/outlets/:id", outletDetail);
  app.get("/products", async (c) => {
    if (c.req.query("view") === "page") return catalogPage(c, "products");
    const rows = await createDb(businessDatabase(c)).query.products.findMany({
      ...page(c),
      columns: { id: true, name: true },
      where: (table, { eq }) => eq(table.active, true),
      orderBy: (table, { asc }) => [asc(table.id)],
    });
    return c.json(rows);
  });

  app.get("/visits/entry-permission", async (c) => {
    const account = c.get("account");
    return c.json({
      allowed:
        account.role === "sales_force" &&
        !!account.salesForceId &&
        (!account.demo || demoWriteEnabled(c.env)),
      demo: account.demo ?? null,
    });
  });
  app.get("/visits/export.xlsx", exportVisits);
  app.get("/visits/outlet-options", visitOutletOptions);
  app.get("/visits", listVisits);
  app.get("/visits/:id", visitDetail);

  app.get("/stock-reports/:id", async (c) => {
    const row = await createDb(
      businessDatabase(c)
    ).query.stockReports.findFirst({
      where: (t, { and, eq }) =>
        and(
          eq(t.id, c.req.param("id")!),
          operationalScope(c.get("account").id, t.reporterSalesForceId)
        ),
      with: {
        outlet: { columns: { id: true, name: true, businessId: true } },
        items: {
          orderBy: (t, { asc }) => [asc(t.productId)],
          with: { product: { columns: { id: true, name: true } } },
        },
        reporterSalesForce: { columns: { id: true, name: true } },
      },
    });
    if (!row) return c.json({ error: "Not found" }, 404);
    return c.json({
      ...toStockReport(row),
      reporter: row.reporterSalesForce,
      outlet: row.outlet,
      items: row.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        product: item.product,
      })),
    });
  });

  app.get("/stock-reports", async (c) => {
    const linked = c.req.query("visitId");
    const association = linked
      ? sql`${stockReports.visitId}=${linked} AND EXISTS(SELECT 1 FROM visits linked_visit WHERE linked_visit.id=${linked} AND ${operationalScope(c.get("account").id, sql.raw("linked_visit.sales_force_id"))})`
      : c.req.query("unlinked") === "true"
        ? sql`${stockReports.visitId} IS NULL`
        : sql`1=1`;
    const query = createDb(businessDatabase(c)).query.stockReports.findMany({
      ...page(c),
      where: (table, { and, eq }) =>
        and(
          operationalScope(c.get("account").id, table.reporterSalesForceId),
          association,
          c.req.query("reporterSalesForceId")
            ? eq(
                table.reporterSalesForceId,
                c.req.query("reporterSalesForceId")!
              )
            : undefined,
          c.req.query("salesForceId")
            ? eq(table.reporterSalesForceId, c.req.query("salesForceId")!)
            : undefined,
          c.req.query("outletId")
            ? eq(table.outletId, c.req.query("outletId")!)
            : undefined
        ),
      orderBy: (table, { desc, asc }) => [
        desc(table.reportedAt),
        asc(table.id),
      ],
      with: {
        outlet: { columns: { id: true, name: true, businessId: true } },
        reporterSalesForce: { columns: { id: true, name: true } },
        items: {
          orderBy: (table, { asc }) => [asc(table.productId)],
          with: { product: { columns: { id: true, name: true } } },
        },
      },
    });
    if (c.req.query("view") !== "page")
      return c.json((await query).map(toStockReport));
    const conditions = [
      operationalScope(c.get("account").id, stockReports.reporterSalesForceId),
      association,
    ];
    for (const key of ["reporterSalesForceId", "salesForceId"] as const) {
      const value = c.req.query(key);
      if (value)
        conditions.push(sql`${stockReports.reporterSalesForceId} = ${value}`);
    }
    const outletId = c.req.query("outletId");
    if (outletId) conditions.push(sql`${stockReports.outletId} = ${outletId}`);
    const [rows, totals] = await createDb(businessDatabase(c)).batch([
      query,
      createDb(businessDatabase(c))
        .select({ total: sql<number>`count(*)` })
        .from(stockReports)
        .where(sql.join(conditions, sql` and `)),
    ]);
    return c.json({
      items: rows.map((report) => ({
        ...toStockReport(report),
        reporter: report.reporterSalesForce,
        outlet: report.outlet,
        items: report.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          product: item.product,
        })),
      })),
      total: totals[0]!.total,
    });
  });

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.onError((error, c) => {
    reportTelegramFailure(error, {
      layer: "api",
      stage: "api_handler",
      httpStatus: 503,
    });
    return c.json({ error: "Service unavailable" }, 503);
  });

  return app;
}

export default createApp();
