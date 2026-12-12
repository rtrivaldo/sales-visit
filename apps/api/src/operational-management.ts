import {
  managementReadSchema,
  productManagementQuerySchema,
  scheduleBatchSchema,
  scheduleEditSchema,
  scheduleRemoveSchema,
  productCreateSchema,
  productEditSchema,
  productStatusSchema,
  type ManagementResult,
} from "@sales-visit/contracts";
import { outletAssignmentChangeSchema } from "@sales-visit/contracts";
import { sql, SQLiteSyncDialect } from "@sales-visit/db";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";

import {
  businessDatabase,
  dedicatedDemoSql,
  webCredential,
} from "./database-context.ts";
import { demoWriteEnabled, demoEligibility } from "./demo-auth.ts";
import { webDemoCatalogScope, demoOutletPredicate } from "./demo-data.ts";
import { operationalScope } from "./read-scope.ts";
import { authenticateWeb, hashToken, type WebEnv } from "./web-auth.ts";
const dialect = new SQLiteSyncDialect();
function statement(c: Context<WebEnv>, value: ReturnType<typeof sql>) {
  const q = dialect.sqlToQuery(value);
  return businessDatabase(c)
    .prepare(q.sql)
    .bind(...q.params);
}
async function live(c: Context<WebEnv>, admin = false, write = false) {
  const hash = await hashToken(webCredential(c.req.raw)!.token),
    demo = !!c.get("account").demo;
  return sql`EXISTS(SELECT 1 FROM web_sessions session JOIN users u ON u.id=session.user_id
 WHERE session.token_hash=${hash} AND u.id=${c.get("account").id} AND session.revoked_at IS NULL AND session.expires_at>unixepoch('subsec')*1000
 AND session.demo_mode=${demo ? 1 : 0} AND u.status='active' AND ${admin ? sql`u.role IN ('owner','admin')` : sql`u.role IN ('owner','admin','supervisor')`}
 AND EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm=${demo ? "demo" : "real"} AND maintenance=0)
 AND ${demo ? sql`${write && !demoWriteEnabled(c.env) ? 0 : 1}=1 AND ${sql.raw(demoEligibility)}` : sql`EXISTS(SELECT 1 FROM telegram_identities t WHERE t.user_id=u.id)`})`;
}
// Selection-only catalog policy, intentionally separate from Directory visibility.
export const assignmentOutletScope = (user: string) =>
  webDemoCatalogScope(user, demoOutletPredicate("o"));
function sfScope(c: Context<WebEnv>, id: ReturnType<typeof sql>) {
  return operationalScope(c.get("account").id, id);
}
function jsonExpected(
  alias: string,
  e: {
    salesForceId: string;
    outletId: string;
    weekday: number;
    updatedAt: number;
  }
) {
  const s = sql.raw(alias);
  return sql`${s}.sales_force_id=${e.salesForceId} AND ${s}.outlet_id=${e.outletId} AND ${s}.weekday=${e.weekday} AND ${s}.updated_at=${e.updatedAt}`;
}
function eligibility(c: Context<WebEnv>, ids: string[]) {
  return sql`NOT EXISTS(SELECT 1 FROM json_each(${JSON.stringify(ids)}) wanted WHERE NOT EXISTS(SELECT 1 FROM outlets o WHERE o.id=wanted.value AND ${assignmentOutletScope(c.get("account").id)}))`;
}
async function readInput(c: Context<WebEnv>) {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}
function queryValid(c: Context<WebEnv>, keys: string[]) {
  return (
    c.req.url.length <= 16384 &&
    !Object.keys(c.req.query()).some(
      (k) => !keys.includes(k) || (c.req.queries(k)?.length ?? 0) > 1
    )
  );
}
async function mutate(
  c: Context<WebEnv>,
  requestId: string,
  kind: string,
  payload: object,
  scope: ReturnType<typeof sql>,
  resource: ReturnType<typeof sql>,
  effects?: (guard: ReturnType<typeof sql>) => ReturnType<typeof sql>[]
) {
  const guard = await live(c, kind.startsWith("product."), true),
    user = c.get("account").id,
    realm = c.get("account").demo ? "demo" : "real",
    body = JSON.stringify(payload),
    attemptId = crypto.randomUUID(),
    storedBody = effects ? JSON.stringify({ ...payload, attemptId }) : body;
  const effectGuard = sql`EXISTS(SELECT 1 FROM operational_write_context WHERE id=1 AND batch_id=${requestId})`;
  // Both authorization and all-resource validation are in the INSERT that fires
  // mutation/audit triggers. D1 executes this batch as one serialized transaction.
  const results = await businessDatabase(c).batch<Record<string, unknown>>([
    statement(
      c,
      sql`INSERT INTO operational_mutation_receipts(id,actor_user_id,actor_role,realm,kind,payload)
 SELECT ${requestId},u.id,u.role,${realm},${kind},${storedBody} FROM users u WHERE u.id=${user} AND ${guard} AND ${scope} AND ${resource}
 ON CONFLICT(id) DO NOTHING RETURNING id`
    ),
    ...(effects
      ? [
          statement(
            c,
            sql`INSERT INTO operational_write_context(id,actor_user_id,actor_role,batch_id) SELECT 1,actor_user_id,actor_role,id FROM operational_mutation_receipts WHERE id=${requestId} AND json_extract(payload,'$.attemptId')=${attemptId} AND actor_user_id=${user} AND realm=${realm} AND kind=${kind} AND ${guard} AND ${scope}`
          ),
          ...effects(effectGuard).map((query) => statement(c, query)),
          statement(
            c,
            sql`DELETE FROM operational_write_context WHERE id=1 AND batch_id=${requestId}`
          ),
        ]
      : []),
    statement(
      c,
      sql`SELECT kind,${effects ? sql`json_remove(payload,'$.attemptId')` : sql`payload`} AS payload FROM operational_mutation_receipts WHERE id=${requestId} AND actor_user_id=${user} AND realm=${realm} AND ${guard} AND ${scope}`
    ),
    statement(
      c,
      sql`SELECT (SELECT count(*) FROM visit_schedule_audit WHERE batch_id=${requestId})+(SELECT count(*) FROM product_master_audit WHERE batch_id=${requestId}) AS changed`
    ),
  ]);
  const inserted = results[0],
    receipt = results.at(-2),
    counts = results.at(-1);
  const found = receipt!.results[0];
  if (
    !found &&
    !(await statement(c, sql`SELECT 1 WHERE ${guard} AND ${scope}`).first())
  )
    return c.json(
      { error: "Akses berubah. Muat ulang akun dan pilihan." },
      403
    );
  if (!found)
    return c.json(
      {
        error:
          "Jadwal/produk berubah, tidak tersedia, atau di luar akses. Muat ulang pilihan.",
      },
      409
    );
  if (found.kind !== kind || found.payload !== body)
    return c.json(
      { error: "ID permintaan telah digunakan untuk data berbeda." },
      409
    );
  const changed = Number(counts!.results[0]!.changed),
    requested =
      "outletIds" in payload
        ? (payload as { outletIds: string[]; weekdays: number[] }).outletIds
            .length *
          (payload as { outletIds: string[]; weekdays: number[] }).weekdays
            .length
        : changed;
  return c.json({
    requestId,
    changed,
    existing: requested - changed,
    replayed: !inserted!.results.length,
  } satisfies ManagementResult);
}
function routes(admin = false) {
  const app = new Hono<WebEnv>();
  app.use("*", async (c, next) => {
    const account = await authenticateWeb(c);
    if (!account) return c.json({ error: "Unauthorized" }, 401);
    if (
      !["owner", "admin", ...(admin ? [] : ["supervisor"])].includes(
        account.role ?? ""
      )
    )
      return c.json({ error: "Forbidden" }, 403);
    if (c.req.method !== "GET" && account.demo && !demoWriteEnabled(c.env))
      return c.json({ error: "Demo hanya-baca." }, 403);
    c.set("account", account);
    await next();
  });
  app.use(
    "*",
    bodyLimit({
      maxSize: 32768,
      onError: (c) =>
        c.json({ error: "Maksimal 100 kombinasi dalam satu transaksi." }, 413),
    })
  );
  return app;
}
export function scheduleManagementRoutes() {
  const app = routes();
  app.get("/sales-force", async (c) => {
    const parsed = managementReadSchema.safeParse(c.req.query());
    if (
      !parsed.success ||
      !queryValid(c, Object.keys(managementReadSchema.shape))
    )
      return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      guard = await live(c),
      rows = await statement(
        c,
        sql`SELECT sf.id,sf.name,(SELECT display_name FROM users supervisor JOIN sales_force_supervisors a ON a.supervisor_user_id=supervisor.id WHERE a.sales_force_id=sf.id) AS supervisorName FROM sales_force sf WHERE ${guard} AND ${sfScope(c, sql`sf.id`)} AND sf.id>${q.after ?? ""} AND instr(lower(sf.id||' '||sf.name),lower(${q.q}))>0 ORDER BY sf.id LIMIT 26`
      ).all();
    const items = rows.results.slice(0, 25);
    return c.json({
      items,
      next: rows.results.length > 25 ? items.at(-1)!.id : null,
    });
  });
  app.get("/outlets", async (c) => {
    const parsed = managementReadSchema.safeParse(c.req.query());
    if (
      !parsed.success ||
      !queryValid(c, Object.keys(managementReadSchema.shape))
    )
      return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      guard = await live(c),
      rows = await statement(
        c,
        sql`SELECT o.id,o.name,o.business_id AS businessId,o.no_rs AS noRs,
 (SELECT json_group_array(weekday) FROM visit_schedules s WHERE s.outlet_id=o.id AND s.sales_force_id=${q.salesForceId ?? ""} AND ${sfScope(c, sql`s.sales_force_id`)}) AS weekdays
 FROM outlets o WHERE ${guard} AND ${assignmentOutletScope(c.get("account").id)} AND o.id>${q.after ?? ""} AND instr(lower(o.name||' '||coalesce(o.business_id,'')||' '||coalesce(o.no_rs,'')),lower(${q.q}))>0
 AND (${q.salesForceId ?? null} IS NULL OR ${sfScope(c, sql`${q.salesForceId ?? ""}`)}) ORDER BY o.id LIMIT 26`
      ).all<Record<string, unknown>>();
    const items = rows.results.slice(0, 25).map((r) => ({
      ...r,
      id: String(r.id),
      weekdays: JSON.parse(String(r.weekdays)) as number[],
    }));
    return c.json({
      items,
      next: rows.results.length > 25 ? items.at(-1)!.id : null,
    });
  });
  app.get("/workload", async (c) => {
    const parsed = managementReadSchema.safeParse(c.req.query());
    if (
      !parsed.success ||
      !queryValid(c, Object.keys(managementReadSchema.shape))
    )
      return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      guard = await live(c),
      cte = sql`WITH members AS(SELECT sf.id,sf.name FROM sales_force sf WHERE ${guard} AND ${sfScope(c, sql`sf.id`)} AND instr(lower(sf.name||' '||sf.id),lower(${q.q}))>0), plans AS(SELECT s.* FROM visit_schedules s JOIN members sf ON sf.id=s.sales_force_id JOIN outlets o ON o.id=s.outlet_id WHERE ${assignmentOutletScope(c.get("account").id)} AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=0))`;
    const [rows, total, days] = await businessDatabase(c).batch<
      Record<string, unknown>
    >([
      statement(
        c,
        sql`${cte} SELECT m.id,m.name,json_array(${sql.join(
          Array.from(
            { length: 7 },
            (_, i) => sql`coalesce(sum(s.weekday=${i + 1}),0)`
          ),
          sql`,`
        )}) AS days,count(s.id) AS total FROM members m LEFT JOIN plans s ON s.sales_force_id=m.id GROUP BY m.id ORDER BY m.name COLLATE NOCASE,m.id LIMIT 25 OFFSET min(${(q.page - 1) * 25},(SELECT max(0,CAST((count(*)-1)/25 AS INTEGER)) FROM members)*25)`
      ),
      statement(c, sql`${cte} SELECT count(*) AS total FROM members`),
      statement(
        c,
        sql`${cte} SELECT weekday,count(*) AS total FROM plans GROUP BY weekday`
      ),
    ]);
    const count = Number(total!.results[0]!.total),
      daily = Array.from({ length: 7 }, (_, i) =>
        Number(days!.results.find((r) => r.weekday === i + 1)?.total ?? 0)
      );
    return c.json({
      items: rows!.results.map((r) => ({
        ...r,
        days: JSON.parse(String(r.days)),
      })),
      total: count,
      page: Math.min(q.page, Math.max(1, Math.ceil(count / 25))),
      days: daily,
      weeklyTotal: daily.reduce((a, b) => a + b, 0),
    });
  });
  for (const action of ["preview", "bulk"])
    app.post("/" + action, async (c) => {
      const parsed = scheduleBatchSchema.safeParse(await readInput(c));
      if (!parsed.success)
        return c.json(
          {
            error:
              "Pilih Sales Force, outlet dan hari; maksimal 100 kombinasi per transaksi.",
          },
          400
        );
      const q = parsed.data,
        payload = {
          salesForceId: q.salesForceId,
          outletIds: q.outletIds.toSorted(),
          weekdays: q.weekdays.toSorted((a, b) => a - b),
        },
        scope = sfScope(c, sql`${q.salesForceId}`),
        eligible = eligibility(c, q.outletIds);
      if (action === "bulk")
        return mutate(
          c,
          q.requestId,
          "schedule.bulk",
          payload,
          scope,
          eligible
        );
      const guard = await live(c),
        result = await statement(
          c,
          sql`SELECT (SELECT count(*) FROM json_each(${JSON.stringify(q.outletIds)}) o CROSS JOIN json_each(${JSON.stringify(q.weekdays)}) w WHERE EXISTS(SELECT 1 FROM visit_schedules s WHERE s.sales_force_id=${q.salesForceId} AND s.outlet_id=o.value AND s.weekday=w.value)) AS existing WHERE ${guard} AND ${scope} AND ${eligible}`
        ).first<{ existing: number }>();
      if (!result)
        return c.json(
          { error: "Pilihan tidak tersedia atau di luar akses." },
          403
        );
      const requested = q.outletIds.length * q.weekdays.length;
      return c.json({
        requested,
        existing: result.existing,
        created: requested - result.existing,
      });
    });
  // The existing receipt driver treats this new kind as a no-op. Group effects
  // run in this SAME D1 batch, gated by a fresh server-only attempt marker, never
  // by changes() or by an old receipt. Existing audit triggers capture each row.
  app.post("/outlet", async (c) => {
    const parsed = outletAssignmentChangeSchema.safeParse(await readInput(c));
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      days = q.weekdays.toSorted((a, b) => a - b),
      expected = q.expected.toSorted((a, b) => a.id.localeCompare(b.id)),
      scope = sql`${sfScope(c, sql`${q.salesForceId}`)} AND ${sfScope(c, sql`${q.targetSalesForceId}`)}`;
    const source = sql`s.sales_force_id=${q.salesForceId} AND s.outlet_id=${q.outletId}`;
    const resource = sql`${eligibility(c, [q.outletId])} AND (SELECT count(*) FROM visit_schedules s WHERE ${source})=${expected.length}
     AND NOT EXISTS(SELECT 1 FROM json_each(${JSON.stringify(expected)}) e WHERE NOT EXISTS(SELECT 1 FROM visit_schedules s WHERE ${source} AND s.id=json_extract(e.value,'$.id') AND s.weekday=json_extract(e.value,'$.weekday') AND s.updated_at=json_extract(e.value,'$.updatedAt') AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=0)))
     AND (${q.salesForceId}=${q.targetSalesForceId} OR NOT EXISTS(SELECT 1 FROM visit_schedules s WHERE s.sales_force_id=${q.targetSalesForceId} AND s.outlet_id=${q.outletId} AND s.weekday IN(SELECT value FROM json_each(${JSON.stringify(days)}))))`;
    return mutate(
      c,
      q.requestId,
      "schedule.outlet",
      {
        salesForceId: q.salesForceId,
        outletId: q.outletId,
        targetSalesForceId: q.targetSalesForceId,
        weekdays: days,
        expected,
      },
      scope,
      resource,
      (guard) => [
        sql`DELETE FROM visit_schedules WHERE sales_force_id=${q.salesForceId} AND outlet_id=${q.outletId} AND weekday NOT IN(SELECT value FROM json_each(${JSON.stringify(days)})) AND ${guard}`,
        sql`UPDATE visit_schedules SET sales_force_id=${q.targetSalesForceId},updated_at=max(updated_at+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE sales_force_id=${q.salesForceId} AND outlet_id=${q.outletId} AND ${q.salesForceId}<>${q.targetSalesForceId} AND ${guard}`,
        sql`INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) SELECT 'wm:'||${q.requestId}||':'||day.value,${q.targetSalesForceId},${q.outletId},day.value FROM json_each(${JSON.stringify(days)}) day WHERE ${guard} AND NOT EXISTS(SELECT 1 FROM visit_schedules WHERE sales_force_id=${q.targetSalesForceId} AND outlet_id=${q.outletId} AND weekday=day.value)`,
      ]
    );
  });
  app.patch("/:id", async (c) => {
    const parsed = scheduleEditSchema.safeParse(await readInput(c));
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      id = c.req.param("id"),
      scope = sql`${sfScope(c, sql`${q.expected.salesForceId}`)} AND ${sfScope(c, sql`${q.salesForceId}`)}`;
    return mutate(
      c,
      q.requestId,
      "schedule.update",
      {
        id,
        expected: q.expected,
        salesForceId: q.salesForceId,
        outletId: q.outletId,
        weekday: q.weekday,
      },
      scope,
      sql`${eligibility(c, [q.expected.outletId, q.outletId])} AND EXISTS(SELECT 1 FROM visit_schedules s WHERE s.id=${id} AND ${jsonExpected("s", q.expected)} AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=0)) AND NOT EXISTS(SELECT 1 FROM visit_schedules WHERE id<>${id} AND sales_force_id=${q.salesForceId} AND outlet_id=${q.outletId} AND weekday=${q.weekday})`
    );
  });
  app.delete("/:id", async (c) => {
    const parsed = scheduleRemoveSchema.safeParse(await readInput(c));
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      id = c.req.param("id");
    return mutate(
      c,
      q.requestId,
      "schedule.delete",
      { id, expected: q.expected },
      sfScope(c, sql`${q.expected.salesForceId}`),
      sql`${eligibility(c, [q.expected.outletId])} AND EXISTS(SELECT 1 FROM visit_schedules s WHERE s.id=${id} AND ${jsonExpected("s", q.expected)} AND (${sql.raw(dedicatedDemoSql)} OR s.demo_only=0))`
    );
  });
  return app;
}
export function productManagementRoutes() {
  const app = routes(true);
  app.get("/", async (c) => {
    const parsed = productManagementQuerySchema.safeParse(c.req.query());
    if (
      !parsed.success ||
      !queryValid(c, Object.keys(productManagementQuerySchema.shape))
    )
      return c.json({ error: "Invalid request" }, 400);
    const q = parsed.data,
      guard = await live(c, true),
      where = sql`${guard} AND instr(lower(name||' '||id),lower(${q.q}))>0 AND (${q.status}='all' OR active=${q.status === "active" ? 1 : 0})`,
      key = sql.raw(
        {
          name: "name COLLATE NOCASE",
          active: "active",
          updatedAt: "updated_at",
        }[q.sort]
      ),
      dir = sql.raw(q.direction.toUpperCase());
    const [rows, counts] = await businessDatabase(c).batch<
      Record<string, unknown>
    >([
      statement(
        c,
        sql`SELECT id,name,active,updated_at,revision FROM products WHERE ${where} ORDER BY (${key} IS NULL),${key} ${dir},id LIMIT 25 OFFSET min(${(q.page - 1) * 25},(SELECT max(0,CAST((count(*)-1)/25 AS INTEGER)) FROM products WHERE ${where})*25)`
      ),
      statement(c, sql`SELECT count(*) AS total FROM products WHERE ${where}`),
    ]);
    const total = Number(counts!.results[0]!.total);
    return c.json({
      items: rows!.results.map((r) => ({
        id: r.id,
        name: r.name,
        active: !!r.active,
        revision: r.revision,
        updatedAt:
          r.updated_at == null
            ? null
            : new Date(Number(r.updated_at)).toISOString(),
      })),
      total,
      page: Math.min(q.page, Math.max(1, Math.ceil(total / 25))),
    });
  });
  app.post("/", async (c) => {
    const p = productCreateSchema.safeParse(await readInput(c));
    if (!p.success)
      return c.json(
        { error: "Nama Produk wajib diisi, maksimal 256 karakter." },
        400
      );
    return mutate(
      c,
      p.data.requestId,
      "product.create",
      { name: p.data.name },
      sql`1=1`,
      sql`1=1`
    );
  });
  app.patch("/:id", async (c) => {
    const p = productEditSchema.safeParse(await readInput(c));
    if (!p.success) return c.json({ error: "Nama Produk tidak valid." }, 400);
    const q = p.data,
      id = c.req.param("id");
    return mutate(
      c,
      q.requestId,
      "product.update",
      { id, name: q.name, expectedRevision: q.expectedRevision },
      sql`1=1`,
      sql`EXISTS(SELECT 1 FROM products WHERE id=${id} AND revision=${q.expectedRevision})`
    );
  });
  app.patch("/:id/status", async (c) => {
    const p = productStatusSchema.safeParse(await readInput(c));
    if (!p.success) return c.json({ error: "Invalid request" }, 400);
    const q = p.data,
      id = c.req.param("id");
    return mutate(
      c,
      q.requestId,
      "product.status",
      { id, active: q.active, expectedRevision: q.expectedRevision },
      sql`1=1`,
      sql`EXISTS(SELECT 1 FROM products WHERE id=${id} AND revision=${q.expectedRevision})`
    );
  });
  return app;
}
